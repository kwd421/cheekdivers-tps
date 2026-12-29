// Roof sight parity (W3): each seeded field is built in the real game; the roof
// records' ray test (WorldQuery.roofHits, engine/lib/geometry/triangle-ray.js)
// must give the same hits as the old path, three.js Raycaster on proxy roof
// meshes (rules/game/sight.js before W3), rebuilt here in Node from the
// page's roof geometry. Eye/target grids around each roofed building
// (ground, head, above the roof, a high ledge) and across the map, with the
// sight window (endpoint tolerance) and the bullet window (0..distance).
//   node tools/headless/roof-parity.mjs [--seeds 3,7]
// Run on the development build (node build.mjs --dev-api).
import * as THREE from "three";
import { fieldSeeds } from "./tps-controls.mjs";
import { openGame } from "./harness.mjs";

const TOLERANCE = 1e-5;

// In the page: the roof meshes as the old SightQuery picked them, the eye and
// target points, and the new answers for every ordered pair. Outline twins
// (userData.outline) are attached after the AI built its SightQuery
// (view/game/traversal.js), so the old path never saw them.
const PAGE = `(() => {
  const owner = window.__reedlineRaid, map = owner.map, query = owner.query;
  const meshes = [], owners = [], seen = new Map();
  for (const building of map.buildings || []) {
    const roof = building.userData.roof;
    if (!roof) continue;
    if (!seen.has(building)) { seen.set(building, owners.length); owners.push(building.uuid); }
    roof.updateWorldMatrix(true, true);
    roof.traverse((o) => {
      if (!o.isMesh || o.isInstancedMesh || o.material?.transparent || o.userData.outline) return;
      const g = o.geometry, p = g.attributes.position, positions = [];
      for (let i = 0; i < (p?.count || 0); i++) positions.push(p.getX(i), p.getY(i), p.getZ(i));
      meshes.push({ owner: building.uuid, matrix: [...o.matrixWorld.elements], positions,
        index: g.index ? Array.from(g.index.array) : null, drawRange: [g.drawRange.start, g.drawRange.count],
        box: g.boundingBox && [...g.boundingBox.min.toArray(), ...g.boundingBox.max.toArray()],
        sphere: g.boundingSphere && [...g.boundingSphere.center.toArray(), g.boundingSphere.radius],
        morph: Object.keys(g.morphAttributes).length });
    });
  }
  // Sloping road beds share the roof ray query. Static scene batching has
  // already merged their meshes, so rebuild them from the captured triangles.
  for (const deck of map.decks ?? []) meshes.push({
    owner: -1, matrix: deck.matrix, positions: Array.from(deck.triangles),
    drawRange: [0, null], box: deck.box,
  });
  const ground = (x, z) => map.height(x, z), groups = [];
  const grid = (x0, x1, z0, z1, n, heights) => {
    const points = [];
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const x = x0 + (x1 - x0) * (i + 0.37) / n, z = z0 + (z1 - z0) * (j + 0.61) / n;
      for (const h of heights) points.push({ x, y: h(x, z), z });
    }
    return points;
  };
  // World bounds per owner from the records' local boxes.
  const bounds = new Map();
  for (const r of query.space.roofs || []) {
    const b = bounds.get(r.owner) || { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity, z0: Infinity, z1: -Infinity };
    const m = r.matrix;
    for (const cx of [r.box[0], r.box[3]]) for (const cy of [r.box[1], r.box[4]]) for (const cz of [r.box[2], r.box[5]]) {
      const x = m[0] * cx + m[4] * cy + m[8] * cz + m[12], y = m[1] * cx + m[5] * cy + m[9] * cz + m[13], z = m[2] * cx + m[6] * cy + m[10] * cz + m[14];
      b.x0 = Math.min(b.x0, x); b.x1 = Math.max(b.x1, x); b.y0 = Math.min(b.y0, y); b.y1 = Math.max(b.y1, y); b.z0 = Math.min(b.z0, z); b.z1 = Math.max(b.z1, z);
    }
    bounds.set(r.owner, b);
  }
  for (const b of bounds.values())
    groups.push(grid(b.x0 - 3, b.x1 + 3, b.z0 - 3, b.z1 + 3, 4, [(x, z) => ground(x, z) + 1.04,
      (x, z) => ground(x, z) + 1.7, () => (b.y0 + b.y1) / 2, () => b.y1 + 2, () => b.y1 + 8]));
  if (bounds.size) groups.push(grid(-map.width / 2, map.width / 2, -map.depth / 2, map.depth / 2, 10,
    [(x, z) => ground(x, z) + 1.7, (x, z) => ground(x, z) + 12]));
  const results = groups.map((points) => {
    const out = [];
    for (const a of points) for (const b of points) {
      if (a === b) continue;
      const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d <= 0.001) { out.push(null, null); continue; }
      const e = Math.min(0.002, 0.002 / d);
      for (const [near, far] of [[d * e, d * (1 - e)], [0, d]]) {
        const hits = query.roofHits(a, dx, dy, dz, d, near, far);
        if (query.roofHits(a, dx, dy, dz, d, near, far, true) !== Boolean(hits.length))
          throw new Error("Boolean roof query differs from the sorted intersections");
        out.push(hits.map((h) => [h.owner, h.distance]));
      }
    }
    return out;
  });
  return { meshes, owners, groups, results, decks: map.decks?.length || 0, records: (query.space.roofs || []).length };
})()`;

function proxies(meshes) {
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  return meshes.map((m) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(new Float64Array(m.positions), 3));
    if (m.index) geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(m.index), 1));
    geometry.setDrawRange(m.drawRange[0], m.drawRange[1] ?? Infinity);
    if (m.box) geometry.boundingBox = new THREE.Box3(new THREE.Vector3().fromArray(m.box), new THREE.Vector3().fromArray(m.box, 3));
    else geometry.computeBoundingBox();
    if (m.sphere) geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3().fromArray(m.sphere), m.sphere[3]);
    const proxy = new THREE.Mesh(geometry, material);
    proxy.matrixAutoUpdate = false;
    proxy.matrixWorld.fromArray(m.matrix);
    proxy.userData.roofOwner = m.owner;
    return proxy;
  });
}

// rules/game/sight.js intersectRoofs before W3.
function oldHits(meshes, ray, from, dx, dy, dz, distance, near, far) {
  ray.set(new THREE.Vector3(from.x, from.y, from.z), new THREE.Vector3(dx, dy, dz).divideScalar(distance));
  ray.near = near;
  ray.far = far;
  return ray.intersectObjects(meshes, false).map((hit) => [hit.object.userData.roofOwner, hit.distance]);
}

const game = await openGame({ width: 960, height: 540 });
let failures = 0, total = 0, withHits = 0, maxError = 0;
try {
  await game.setGraphics();
  for (const id of fieldSeeds([79])) {
    await game.openDeck({ seed: id, flags: "manual-clock", job: "mill" });
    await game.deploy({ waitForLanding: false });
    const page = await game.evaluate(PAGE);
    if (id === 79 && !page.decks) throw new Error("Expected bridge geometry on the mill field, seed 79");
    if (page.records !== page.meshes.length) { console.log(`FAIL ${id}: ${page.records} records for ${page.meshes.length} roof meshes`); failures++; }
    if (!page.meshes.length) { console.log(`skip ${id}: no roofs`); continue; }
    const meshes = proxies(page.meshes), ray = new THREE.Raycaster();
    let mapPairs = 0, mapHits = 0, mapError = 0, mapFailures = 0;
    page.groups.forEach((points, g) => {
      let k = 0;
      for (const a of points) for (const b of points) {
        if (a === b) continue;
        const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        const e = Math.min(0.002, 0.002 / d);
        for (const [near, far] of [[d * e, d * (1 - e)], [0, d]]) {
          const fresh = page.results[g][k++];
          if (d <= 0.001) continue;
          const old = oldHits(meshes, ray, a, dx, dy, dz, d, near, far);
          mapPairs++;
          if (old.length) mapHits++;
          let same = fresh.length === old.length;
          for (let i = 0; same && i < old.length; i++) {
            const error = Math.abs(fresh[i][1] - old[i][1]);
            mapError = Math.max(mapError, error);
            same = (fresh[i][0] === -1 ? -1 : page.owners[fresh[i][0]]) === old[i][0] && error <= TOLERANCE;
          }
          if (!same && mapFailures++ < 3)
            console.log(`  ${id} differs`, JSON.stringify({ a, b, near, far, old, fresh }));
        }
      }
    });
    if (!mapHits) throw new Error("No ray crossed the recorded surfaces");
    const morph = page.meshes.filter((m) => m.morph).length;
    console.log(`${mapFailures ? "FAIL" : "same"} ${id}: ${page.meshes.length} meshes, ${page.owners.length} buildings, ${page.decks} bridge decks, ` +
      `${mapPairs} rays (${mapHits} hit a deck or roof), max distance error ${mapError.toExponential(2)}` +
      (morph ? `, ${morph} with morph targets` : "") + (mapFailures ? `, ${mapFailures} differ` : ""));
    failures += mapFailures; total += mapPairs; withHits += mapHits; maxError = Math.max(maxError, mapError);
    if (game.errors.length) throw new Error(`  page errors: ${game.errors.slice(0, 3).join(" | ")}`);
  }
} finally { await game.close(); }
console.log(failures ? `roof parity: ${failures} difference(s)` : !total ? "roof parity skipped: no roof geometry in these fields" :
  `roof parity: all ${total} rays same (${withHits} hit a deck or roof), max distance error ${maxError.toExponential(2)}`);
process.exitCode = failures ? 1 : 0;
