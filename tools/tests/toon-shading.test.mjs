import assert from "node:assert/strict";
import { test } from "node:test";
import { createCanvas } from "@napi-rs/canvas";
import * as THREE from "three";
import { celShade } from "../../dist/js/view/actors/sd-toon.js";
import { finishModel, finishUv } from "../../dist/js/view/world/machine-finish.js";
import { fortification } from "../../dist/js/view/world/geometry/props.js";
import { farHills } from "../../dist/js/view/world/geometry/far-hills.js";
import { batchStaticMeshes } from "../../dist/js/engine/core/static-batch.js";
import { toonRampRow, TOON_RAMP_ROWS } from "../../dist/js/engine/render/actors/toon-ramp.js";
import { niloToon, setFlashLights } from "../../dist/js/engine/render/actors/nilo-toon.js";
import { faceCentre, faceOpenUniforms } from "../../dist/js/engine/render/actors/face-light.js";
import { toonMetal, SURFACE_REFLECTION } from "../../dist/js/engine/render/actors/toon-metal.js";
import { animeRealism } from "../../dist/js/engine/core/scene-look.js";
import { RIG_LOOK } from "../../dist/js/engine/render/actors/rig-look.js";
import { MATCAP } from "../../dist/js/engine/render/actors/toon-matcap.js";
import { HorizonSky } from "../../dist/js/engine/render/horizon-sky.js";
import { installSunShadowFade, setSunShadowFade } from "../../dist/js/engine/render/sun-shadow.js";
import { CLOUD_SHADOW_DEFAULTS, cloudShadowUniforms, cloudSkyUniforms, setCloudShadow } from "../../dist/js/engine/render/cloud-shadow.js";

test("ridge and skyline masks survive the static batch without adding a draw", () => {
  const root = new THREE.Group();
  const mesh = farHills(root, {
    base: -5, inner: 70, rings: [[92,48,18,8]], rock: "#768699",
    skyline: [{ kind: "stack", x: 80, z: 22, width: 9, top: 64 }],
  }, "#347846");
  mesh.updateMatrix();
  mesh.matrixAutoUpdate = false;
  batchStaticMeshes(root);
  assert.equal(root.children.length, 1);
  const [batch] = root.children;
  assert.ok(batch.isBatchedMesh);
  const color = batch.geometry.getAttribute("color");
  assert.equal(color.itemSize, 4);
  assert.equal(color.getW(0), 1);
  assert.equal(color.getW(color.count - 1), 0);
  const shader = { ...THREE.ShaderLib.toon, uniforms: {} };
  batch.material.onBeforeCompile(shader);
  assert.equal(shader.uniforms.animeRealism, animeRealism);
  assert.ok(shader.vertexShader.includes("vColor.a = 1."));
});

test("matte grain retains its source UV layout without requesting a packed metal atlas", () => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ name:"fabric" }));
  finishModel(mesh, { fabric: { grain: .75 } });
  celShade(mesh);
  assert.equal(mesh.material.normalMap, null);
  assert.equal(mesh.geometry.attributes.uv2, undefined);
  const shader = { ...THREE.ShaderLib.toon, uniforms: {} };
  mesh.material.onBeforeCompile(shader);
  assert.equal(shader.uniforms.animeRealism, animeRealism);
  assert.equal(shader.uniforms.toonGrain.value, .75);
  assert.equal(shader.uniforms.cloudShadowMap, cloudShadowUniforms.cloudShadowMap);
});

test("ramp rows: names map to their own row, unknown names to surface", () => {
  const names = Object.keys(TOON_RAMP_ROWS);
  assert.deepEqual(names.slice(0, 2), ["surface", "skin"]);
  assert.equal(toonRampRow(), toonRampRow("surface"));
  assert.notEqual(toonRampRow("skin"), toonRampRow("surface"));
  assert.equal(toonRampRow("no-such-row"), toonRampRow("surface"));
  for (const name of names) assert.ok(toonRampRow(name) > 0 && toonRampRow(name) < 1);
});

test("metal: only PBR metal, highlight only with a normal or roughness map", () => {
  const target = new THREE.MeshToonMaterial();
  assert.equal(toonMetal(new THREE.MeshStandardMaterial({ metalness: 0 }), target), null);
  assert.equal(toonMetal(new THREE.MeshLambertMaterial(), target), null);
  const flat = toonMetal(new THREE.MeshStandardMaterial({ metalness: 1 }), target);
  assert.ok(flat && !flat.defines.includes("TOON_SHINE"));
  const mapped = toonMetal(new THREE.MeshStandardMaterial({ metalness: 1, roughnessMap: new THREE.Texture() }), target);
  assert.ok(mapped.defines.includes("TOON_SHINE"));
  assert.notEqual(flat.look, toonMetal(new THREE.MeshStandardMaterial({ metalness: 0.5 }), target).look);
  assert.ok(Number(MATCAP.chromeLuma) > 0.1 && Number(MATCAP.goldLuma) > 0.1);
});

test("paint and glass share one packed sample without displacing albedo, AO or bare materials", () => {
  const root = new THREE.Group(), map = new THREE.Texture();
  const [plate, glass, bare] = ["plate", "window", "bare"].map(name => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ name, map }));
    mesh.geometry.setAttribute("uv1", mesh.geometry.attributes.uv.clone());
    root.add(mesh);
    return mesh;
  });
  const before = plate.geometry.attributes.uv.array.slice();
  finishModel(root, { plate: { surface: "steel" }, window: { surface: "enamel", glaze: true } });
  celShade(root);
  const packed = plate.material.normalMap;
  assert.equal(packed.channel, 2);
  assert.equal(packed, glass.material.normalMap);
  assert.ok(packed.isDataTexture && packed.generateMipmaps && packed.userData.shared);
  assert.equal(bare.material.normalMap, null);
  assert.equal(bare.geometry.attributes.uv2, undefined);
  const keys = new Set();
  for (const mesh of [plate, glass]) {
    const { uv, uv1, uv2, position } = mesh.geometry.attributes;
    assert.deepEqual(uv.array, before);
    assert.deepEqual(uv1.array, before);
    assert.equal(mesh.material.map, map);
    assert.equal(uv2.count, position.count);
    assert.ok(uv2.normalized);
    const { width, height, data } = packed.image;
    for (let i = 0; i < uv2.count; i++) {
      const x = Math.floor(width * uv2.getX(i)), y = Math.floor(height * uv2.getY(i));
      const metal = data[(x + width*y)*4 + 3];
      assert.ok(mesh === plate ? metal > 180 : metal < 40);
    }
    const { vertexShader, fragmentShader } = THREE.ShaderLib.toon;
    const shader = { vertexShader, fragmentShader, uniforms: {} };
    mesh.material.onBeforeCompile(shader, null);
    assert.ok(shader.fragmentShader.includes("#define TOON_PACKED"));
    assert.equal(shader.fragmentShader.includes("#define TOON_GLAZE"), mesh === glass);
    assert.equal(shader.fragmentShader.match(/texture2D\( normalMap,/g)?.length, 1);
    assert.equal(shader.uniforms.animeRealism, animeRealism);
    assert.ok(shader.fragmentShader.includes(SURFACE_REFLECTION));
    assert.equal(shader.uniforms.cloudShadowMap, cloudShadowUniforms.cloudShadowMap);
    assert.equal(shader.uniforms.cloudSkyLayer, cloudSkyUniforms.cloudSkyLayer);
    assert.equal(shader.uniforms.cloudShadowSlide, cloudShadowUniforms.cloudShadowSlide);
    assert.equal(shader.uniforms.toonMatcap, undefined);
    keys.add(mesh.material.customProgramCacheKey());
  }
  assert.equal(keys.size, 2);
});

test("outpost slabs, enamel, fittings and panes keep one opaque draw per assembly", () => {
  const camp = new THREE.Group();
  const build = (kind, w, color, height=2.8, d=2) => fortification(camp, { kind, x:0, z:0, w, height, d, color },0);
  const tank = build("bunker",2,"#ead1aa"), workshop = build("bunker",6,"#ead1aa");
  const wall = build("rampart",8,"#ccc4be");
  assert.equal(tank.geometry,build("bunker",2,"#ead1aa").geometry);
  assert.equal(tank.material.transparent,false);
  const seen = new Set(), folds = new Set(), tiles = new Set(), pressed = new Set();
  let jacket = 0;
  for (const [part,height,grilles=0,louvers=false] of [[tank,2.8],[workshop,2.8,6*26],[wall,2.8],
    [build("barracks",10,undefined,4.05,6),4.05,0,true],[build("service",8,undefined,4.9,6),4.9,0,true],
    [build("service",12,undefined,5.6,6),5.6,0,true],[build("guardDeck",4,undefined,9.6,4),9.6,0,true],
    [build("curtain",16,undefined,3.9),3.9], [build("hall",12,undefined,9.8,6),9.8]]) {
    assert.ok(part.isMesh && !part.children.length && !part.material.transparent);
    let grille = 0;
    assert.equal(part.material,tank.material);
    assert.equal(part.geometry.groups.length,0);
    const { uv, normal, position } = part.geometry.attributes;
    const surface = i => {
      const u = uv.getX(i);
      if (u < 0) {
        const along = Math.abs(normal.getX(i))>.5 ? position.getZ(i) : position.getX(i);
        assert.ok(Math.abs(u+64-along)<1e-5, "pressed ribs follow the long axis");
        return -1;
      }
      if (u < 8) return u;
      if (u >= 128) {
        const span=Math.floor(u)-128, v=uv.getY(i), coat=Math.floor(v/257);
        const expected=Math.round(256*Math.min(1,Math.max(0,position.getY(i)/height)));
        assert.equal(Math.floor(v)%257,expected,"die-formed plate retains the same 257 height steps");
        assert.equal(Math.floor(u),Math.floor(uv.getX(i-i%3)),"one panel extent for each triangle");
        assert.ok(span%64 && span>=64 && span<4096,"both plate axes have a finite extent");
        assert.ok(coat<=3 && Math.abs(u%1-.5)<.461 && Math.abs(v%1-.5)<.461);
        pressed.add(coat);
        return .875+coat/8;
      }
      if (u >= 96) {
        const expected = Math.round(256 * Math.min(1, Math.max(0, position.getY(i) / height)));
        assert.equal(Math.floor(uv.getY(i)), expected, "folded metal retains proportional height");
        return (Math.floor(u)-96)/8;
      }
      if (u>=80) {
        const tile = Math.floor(u), base = i-i%3;
        assert.ok(tile<=86 && Math.floor(uv.getX(base))===tile, "single surface per triangle");
        assert.equal(Math.floor(uv.getY(i)), Math.floor(uv.getY(base)), "single cloth or tarp layer");
        tiles.add(tile);
        return tile===86 ? 2 : .625;
      }
      assert.equal(Math.floor(uv.getY(i)),Math.round(height*100),"the original building height survives the merge");
      const post = u >= 48, paint = (Math.floor(u)-(post ? 48 : 8))/8;
      return !post && paint===.25 && Math.max(Math.abs(normal.getX(i)),Math.abs(normal.getZ(i)))>.96 ? 0 : paint;
    };
    for (let i=0; i<uv.count; i++) {
      const finish = surface(i);
      if (finish>6 && finish<6.5 && uv.getY(i)<.5) {
        const edge = Math.max(Math.abs(finish-6.25),Math.abs(uv.getY(i)-.25));
        folds.add(Math.round(1000*(.235-edge)/.47));
        grille++;
      }
      if (finish>5) continue; // printed instrument
      seen.add(finish);
      assert.equal(finish,surface(i-i%3),"a triangle never blends two surface codes");
      if (finish===0) assert.ok(Math.abs(normal.getY(i))<.29,"no slab joints on top");
      if (part===tank && Math.abs(normal.getY(i))<.001 &&
          Math.abs(Math.hypot(position.getX(i),position.getZ(i))-.821)<1e-4) {
        assert.equal(finish,1,"the blue jacket is enamel");
        jacket++;
      }
    }
    assert.equal(grille/3,grilles,"only the bunker stamps vents into the paint");
    if (louvers) {
      const tilted = Array.from({length:normal.count},(_,i)=>Math.abs(normal.getY(i)));
      assert.ok(tilted.filter(y=>Math.abs(y-Math.sin(.62))<1e-4).length>=6*6, "projecting R41 louver blades");
    }
  }
  assert.ok(jacket>0 && [0,.25,1,1.25,2].every(code=>seen.has(code)));
  assert.deepEqual(folds,new Set([0,35,71,100]),"the outer lip and recessed centre have separate vertices");
  assert.ok([84,85].every(id=>tiles.has(id)), `folded cladding and corrugated steel: ${[...tiles]}`);
  assert.ok(pressed.has(1) && pressed.has(3),"pressed enamel and bare metal share the finish");
  assert.ok(seen.has(.625) && seen.has(2.25), `matte cloth and tinted glass: ${[...seen]}`);
  const shader = { ...THREE.ShaderLib.toon, uniforms:{} };
  const previous = globalThis.document;
  try {
    globalThis.document = { createElement:()=>createCanvas(1,1), createElementNS:()=>({ addEventListener() {} }) };
    tank.material.onBeforeCompile(shader,null);
  } finally {
    if (previous===undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
  // Shared patina, plus the cladding, tarpaulin, end grain and slab branches.
  assert.equal(shader.fragmentShader.match(/texture2D\(map,/g)?.length,7);
  for (const channel of ["plantSurface","plantGrain","plantSiding"]) {
    assert.ok(shader.uniforms[channel].value.isTexture);
    assert.equal(shader.fragmentShader.split("texture2D("+channel+",").length,2);
  }
  assert.equal(shader.fragmentShader.match(/texture2D\(plantSheet,/g)?.length,1);
  assert.equal(shader.uniforms.animeRealism,animeRealism);
  assert.equal(shader.uniforms.cloudShadowMap,cloudShadowUniforms.cloudShadowMap);
  assert.equal(shader.uniforms.cloudSkyLayer,cloudSkyUniforms.cloudSkyLayer);
  assert.equal(shader.vertexShader.match(/uniform bool animeRealism;/g)?.length,1);
  for (const part of camp.children) {
    part.updateMatrix();
    part.matrixAutoUpdate = false;
  }
  celShade(camp);
  batchStaticMeshes(camp);
  assert.equal(camp.children.length,1);
  assert.ok(camp.children[0].isBatchedMesh);
});

test("the metal grain follows the sides, roof and ends at split edges", () => {
  const box = new THREE.BoxGeometry(1.5, 1, 3);
  for (const part of [box, box.toNonIndexed()]) {
    finishUv(part, () => "blued");
    const { uv2 } = part.attributes;
    const index = i => part.index ? part.index.getX(i) : i;
    for (let i = 0; i < 36; i += 3) {
      const a = index(i), b = index(i+1), c = index(i+2);
      const points = [a,b,c].map(v => [uv2.getX(v), uv2.getY(v)]);
      for (const axis of [0,1]) assert.equal(new Set(points.map(p => p[axis])).size, 2);
      assert.equal(new Set(points.map(p => p.join())).size, 3);
    }
  }
});

test("a curved fitting and a flat sheet in the same mesh get independent finish coordinates", () => {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute([
    0,0,0, 2,0,0, 2,0,2, 2,1,2,
    0,0,0, 2,0,0, 2,0,2,
  ], 3));
  geometry.setIndex([0,1,2, 1,2,3, 4,5,6]);
  finishUv(geometry, () => "steel");
  const { uv2 } = geometry.attributes;
  // Two faces meet at 1–2 with shared vertices. The loose sheet
  // occupies the same plane as the first face with its own vertices.
  assert.notEqual(uv2.getX(0), uv2.getX(1));
  assert.equal(uv2.getX(4), uv2.getX(5));
  assert.equal(uv2.getY(5), uv2.getY(6));
  for (const [a,b,c] of [[0,1,2], [1,2,3], [4,5,6]]) {
    const point = i => new THREE.Vector2().fromBufferAttribute(uv2,i);
    assert.ok(Math.abs(point(b).sub(point(a)).cross(point(c).sub(point(a)))) > 0.001);
  }
});

// Metal values are uniforms, not part of the program key: the static batch
// must still keep differing metals (and ramp rows) apart.
test("static batching keeps differing metals and ramp rows in separate batches", () => {
  const root = new THREE.Group(), box = new THREE.BoxGeometry(1, 1, 1);
  const materials = [
    new THREE.MeshStandardMaterial({ color: "#a5bab4", metalness: 0.55, roughness: 0.34 }),
    new THREE.MeshStandardMaterial({ color: "#3b5158", metalness: 0.12, roughness: 0.28 }),
    new THREE.MeshStandardMaterial({ color: "#3b5158", metalness: 0.12, roughness: 0.28 }),
    new THREE.MeshStandardMaterial({ color: "#c49a6c", metalness: 0 }),
    new THREE.MeshStandardMaterial({ color: "#c49a6c", metalness: 0, userData: { toonRamp: "skin" } }),
  ];
  materials.forEach((m, i) => {
    const o = new THREE.Mesh(box, m);
    o.position.x = i * 3;
    o.updateMatrix();
    o.matrixAutoUpdate = false;
    root.add(o);
  });
  celShade(root);
  batchStaticMeshes(root);
  const batches = [];
  root.traverse((o) => { if (o.isBatchedMesh) batches.push(o); });
  // steel | asphalt (two identical copies share) | plain surface | skin row
  assert.equal(batches.length, 4);
  const looks = new Set(batches.map((b) => b.material.userData.lookKey));
  assert.equal(looks.size, 4);
});

// A face's shader: only a flagged material gets it, and "vertex" reads the mark.
function compiled(toonFace, look = {}) {
  const material = new THREE.MeshToonMaterial({ userData: { ...look } });
  if (toonFace) Object.assign(material.userData, { toonFace, toonFaceAt: new THREE.Vector3(0, 1, 0) });
  niloToon(material);
  const { vertexShader, fragmentShader } = THREE.ShaderLib.toon, shader = { uniforms: {}, vertexShader, fragmentShader };
  material.onBeforeCompile(shader, null);
  return { shader, key: material.customProgramCacheKey(), look: material.userData.lookKey };
}

test("painted skin with sub-surface colour uses its own program and retains the opaque pass", () => {
  const options = { toonFixedLight: true, toonScatter: true };
  const pearl = compiled(false, options), plain = compiled(false, { toonFixedLight: true });
  assert.notEqual(pearl.key, plain.key);
  assert.notEqual(pearl.look, plain.look);
  assert.match(pearl.shader.vertexShader, /attribute vec4 _scatter/);
  assert.match(pearl.shader.fragmentShader, /vScatter\.r/);
  assert.equal(pearl.shader.fragmentShader.match(/#include <opaque_fragment>/g)?.length, 1);
  for (const variant of [plain, compiled(true, options), compiled(false, { toonScatter: true })]) {
    assert.doesNotMatch(variant.shader.vertexShader, /_scatter/);
    assert.doesNotMatch(variant.shader.fragmentShader, /vScatter/);
  }
});

test("a barrage lights the world with the strongest two flashes and leaves no light after the blast", () => {
  const u = compiled().shader.uniforms, saved = animeRealism.value, eye = new THREE.Vector3();
  const shots = Array.from({ length: 48 }, (_, i) =>
    ({ at: new THREE.Vector3(48-i, 0, 0), radius: 5, color: new THREE.Color(0xff8844), age: 0 }));
  try {
    animeRealism.value = true;
    setFlashLights(shots, eye);
    assert.equal(u.flashCount.value, 2);
    assert.deepEqual(u.flashSphere.value.map(v => v.x), [1, 2]);
    const power = u.flashColour.value[0].x;
    for (const shot of shots) shot.age = .32;
    shots[0].age = .19;
    setFlashLights(shots, eye);
    assert.equal(u.flashCount.value, 1);
    assert.ok(u.flashColour.value[0].x > 0 && u.flashColour.value[0].x < power);
    animeRealism.value = false;
    setFlashLights(shots, eye);
    assert.equal(u.flashCount.value, 0);
  } finally { setFlashLights(null); animeRealism.value = saved; }
});

test("a live style switch reaches world, rig and sky together, keeping face and skin ramps intact", () => {
  const world = compiled(), grass = compiled(false, { celGround:true, toonFoliage:true });
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xaabbee, 12, 160);
  scene.background = new THREE.Color(0x58bbff);
  const sky = new HorizonSky(scene), u = sky.uniforms, saved = animeRealism.value;
  try {
    animeRealism.value = false;
    sky.update();
    const horizon = { ...u.fogHorizon.value }, zenith = { ...u.fogZenith.value };
    for (const look of [world, grass]) assert.equal(look.shader.uniforms.animeRealism, animeRealism);
    assert.equal(u.animeRealism, animeRealism);
    assert.equal(RIG_LOOK.uniforms.animeRealism, animeRealism);
    assert.ok(grass.shader.fragmentShader.includes("#define TOON_FOLIAGE"));
    for (const look of [compiled(true), compiled("vertex"), compiled(false, { toonRamp:"skin" }), compiled(false, { toonFixedLight:true })]) {
      assert.equal(look.shader.uniforms.animeRealism, undefined);
      assert.ok(!look.shader.fragmentShader.includes("#define TOON_REALISM"));
    }
    animeRealism.value = true;
    sky.update();
    assert.equal(world.shader.uniforms.animeRealism.value, true);
    assert.equal(world.key, compiled().key);
    assert.notDeepEqual(u.fogHorizon.value, horizon);
    assert.notDeepEqual(u.fogZenith.value, zenith);
    animeRealism.value = false;
    sky.update(0, 23);
    assert.equal(u.skySunset.value.y, 1);
    sky.update();
    assert.equal(u.skySunset.value.y, 0);
    assert.deepEqual(u.fogHorizon.value, horizon);
    assert.deepEqual(u.fogZenith.value, zenith);
  } finally {
    animeRealism.value = saved;
    sky.dispose();
  }
});

test("toonFace \"vertex\" picks the face rule by _toonface, other materials keep their shader", () => {
  const plain = compiled(), face = compiled(true), vertex = compiled("vertex");
  // A plain material's vertex shader only gains the cloud shadow's world place (cloud-shadow.js).
  assert.ok(!/vToonFace|_toonface/.test(plain.shader.vertexShader) && plain.shader.vertexShader.includes("vCloudShadowXZ"));
  assert.ok(plain.shader.fragmentShader.includes("niloShadow *= cloudShade();"));
  assert.ok(!face.shader.fragmentShader.includes("cloudShade()"));
  assert.ok(!/faceLit|vToonFace|vFaceOpen/.test(plain.shader.fragmentShader));
  assert.ok(!face.shader.fragmentShader.includes("vToonFace"));
  assert.ok(vertex.shader.vertexShader.includes("vToonFace = _toonface;"));
  assert.ok(vertex.shader.fragmentShader.includes("varying float vToonFace;") && vertex.shader.fragmentShader.includes("faceLit("));
  assert.equal(new Set([plain.key, face.key, vertex.key]).size, 3);
  assert.equal(new Set([plain.look, face.look, vertex.look]).size, 3);
});

// The sun's shadow on a face: one value from the vertex stage, never the
// shadow map's own pixels (its helmet's shadow); the rest of the mesh keeps them.
test("a face takes its shade from the world, one value read at the head's centre", () => {
  const plain = compiled(), face = compiled(true), vertex = compiled("vertex"), fixed = compiled(true, { toonFixedLight: true });
  const sun = /getShadow\( directionalShadowMap/;
  assert.ok(sun.test(plain.shader.fragmentShader) && sun.test(vertex.shader.fragmentShader));
  assert.ok(!sun.test(face.shader.fragmentShader));
  for (const { shader } of [face, vertex, fixed]) {
    assert.ok(shader.vertexShader.includes("vFaceOpen = faceOpen("));
    assert.equal(shader.uniforms.faceWorldDepth, faceOpenUniforms.faceWorldDepth); // shared: a new bake reaches it
    assert.deepEqual(shader.uniforms.toonFaceAt.value.toArray(), [0, 1, 0]);
    assert.ok(shader.fragmentShader.includes("toonShadeFace( material.diffuseColor, dark, u )"));
  }
  assert.ok(fixed.shader.fragmentShader.includes("outgoingLight = toonShadeFace( toonAlbedo"));
});

test("the sun fades by world distance even with a low sun and a shifted depth cache", () => {
  installSunShadowFade(); installSunShadowFade();
  const sun = new THREE.DirectionalLight(), { shadow } = sun;
  Object.assign(shadow.camera, { left: -36, right: 36, top: 36, bottom: -36, near: 1, far: 250 });
  shadow.camera.updateProjectionMatrix();
  const focus = new THREE.Vector3(111, 14, -209);
  const reach = THREE.UniformsUtils.clone(THREE.ShaderLib.toon.uniforms).sunShadowReach.value;
  const amount = point => {
    const p = point.clone().applyMatrix4(shadow.matrix);
    const r2 = ((p.x - .5) ** 2 + (p.y - .5) ** 2) * reach.x ** 2 + ((p.z - reach.z) * reach.y) ** 2;
    return 1 - THREE.MathUtils.smoothstep(r2, .61 ** 2, .98 ** 2);
  };
  try {
    for (const offset of [new THREE.Vector3(-76, 93, 38), new THREE.Vector3(95, 31, 0)]) {
      sun.target.position.copy(focus).addScaledVector(offset, -.15);
      sun.position.copy(sun.target.position).add(offset);
      sun.target.updateMatrixWorld(); sun.updateMatrixWorld(); shadow.updateMatrices(sun);
      setSunShadowFade(shadow, focus);
      for (const axis of [new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0), offset.normalize()]) {
        const at = distance => amount(focus.clone().addScaledVector(axis, distance));
        assert.equal(at(21), 1);
        assert.ok(at(29) > .4 && at(29) < .6);
        assert.equal(at(35.5), 0);
      }
    }
  } finally { setSunShadowFade(); }
  assert.equal(amount(new THREE.Vector3()), 1, "the next scene retains its full shadow");
  for (const source of [THREE.ShaderChunk.lights_fragment_begin, THREE.ShaderChunk.shadowmask_pars_fragment,
    compiled(false, { celGround: true }).shader.fragmentShader, compiled("vertex").shader.fragmentShader])
    assert.equal(source.split("sunShadowWeight(").length, 2);
  assert.ok(compiled(true).shader.vertexShader.includes("sunShadowWeight("));
});

test("faceCentre: the box of the marked vertices the mesh draws", () => {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array([0, 0, 0, 2, 0, 0, 0, 4, 0, 9, 9, 9]), 3));
  geometry.setAttribute("_toonface", new THREE.BufferAttribute(new Float32Array([0, 1, 1, 1]), 1));
  geometry.setIndex([0, 1, 2]);
  assert.deepEqual(faceCentre(geometry).toArray(), [1, 2, 0]);
  assert.deepEqual(faceCentre(geometry, "_toonface").toArray(), [1, 2, 0]);
  geometry.setIndex([1, 1, 1]);
  assert.deepEqual(faceCentre(geometry, "_toonface").toArray(), [2, 0, 0]);
});

// The sky's clouds (horizon-sky.js) read the very uniforms the ground's cloud
// shadows read, so a cloud stands over its shadow and slides with it.
test("a level camera's sky draws the map's clouds from the cloud shadow's data", () => {
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xffffff, 10, 120);
  const sun = new THREE.DirectionalLight();
  const sky = new HorizonSky(scene, { sun });
  const u = sky.mesh.material.uniforms;
  assert.ok(sky.mesh.material.fragmentShader.includes("skyClouds("));
  for (const name of Object.keys(cloudShadowUniforms)) assert.equal(u[name], cloudShadowUniforms[name]);
  setCloudShadow({ height: 90, shade: "#00ff00", light: "#ff0000" });
  assert.deepEqual(u.cloudSkyLayer.value.toArray(), [90, CLOUD_SHADOW_DEFAULTS.rim, CLOUD_SHADOW_DEFAULTS.reach, 0]);
  assert.equal(u.cloudSkyLight.value.getHexString(), "ff0000");
  assert.equal(u.cloudSkyShade.value.getHexString(), "00ff00");
  // Ground and sky cut the one density (cloudDensity) at one level.
  assert.match(sky.mesh.material.fragmentShader, /cloudDensity\( ground \)/);
  assert.match(sky.mesh.material.fragmentShader, /cameraPosition\.xz \+ dir\.xz \* dist - sun\.xz \* cloudSkyLayer\.x/);
  assert.ok(u.cloudShadowShape.value.z > 0 && u.cloudShadowShape.value.z < 1);
  assert.equal(u.cloudShadowShape.value.x, 1);
  setCloudShadow(false);
  assert.equal(u.cloudShadowShape.value.x, 0);
  sky.dispose();
});
