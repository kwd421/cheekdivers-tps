// Coplanar faces: every TPS map is built as the game
// builds it, and no two faces that face the same way may lie in one plane and
// overlap where they can be seen: the depth buffer cannot order them, so they
// flicker (z-fighting). The camera's depth range (renderer.js near 1 m / far
// 1000 m, ~35 m away) separates faces from about 0.1 mm, so faces closer than
// PLANE count as one plane. A DoubleSide material faces both ways, BackSide
// the other way; materials with polygonOffset (decals) have their order set.
// Not counted, as nothing on screen can show them:
// - faces turned down (the camera looks down from far above every map);
// - an overlap covered by a solid standing on it (a wall top under its cap);
// - two faces of one untextured material (they draw the same pixels).
// GLB props are not loaded under Node (their Draco decoder needs a Worker), so
// this covers the geometry the map code builds.
//   node --import ./tools/tests/register-assets.mjs tools/tests/coplanar-faces.test.mjs [map] [seed] [job]
// (TRIS=1 also prints one triangle of each pair, world coordinates.)
import assert from "node:assert/strict";
import fs from "node:fs";
import { createCanvas } from "@napi-rs/canvas";
import * as THREE from "three";

const PLANE = 0.0005, AREA = 1e-5, NORMAL = 0.9999, COVER = 2;

// The map builders make canvases and images while they build.
const element = (tag) => tag === "canvas" ? createCanvas(1, 1) : { style: {}, addEventListener() {}, removeEventListener() {}, setAttribute() {} };
globalThis.document ??= { createElementNS: (_, tag) => element(tag), createElement: element };
globalThis.self ??= globalThis;
globalThis.Image ??= class { addEventListener() {} removeEventListener() {} };
const webFetch = globalThis.fetch;
globalThis.fetch = async (request, options) => {
  const url = String(request?.url ?? request);
  return url.startsWith("file:") ? new globalThis.Response(fs.readFileSync(new URL(url))) : webFetch(request, options);
};
// GLB props stay empty groups (see above); their failed loads are not errors here.
process.on("unhandledRejection", () => {});
const { MAP_FACTORIES } = await import("../../dist/js/view/world/map-factories.js");

function label(object) {
  const names = [];
  for (let o = object; o; o = o.parent) if (o.name || o.userData?.type) names.push(o.name || o.userData.type);
  const m = Array.isArray(object.material) ? object.material[0] : object.material;
  return `${names.slice(0, 3).join("<") || object.geometry.type}${m?.color ? " #" + m.color.getHexString() : ""}`;
}
function shown(object) {
  for (let o = object; o; o = o.parent) {
    if (!o.visible) return false;
    // Only a LOD's first level counts: one level draws at a time.
    if (o.parent?.isLOD && o.parent.levels[0]?.object !== o) return false;
  }
  return true;
}

// Every triangle (flat in `points`, 9 numbers each), and every visible side
// of one as a face: facing normal, plane offset, owner.
function collect(root) {
  const points = [], faces = [], a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(),
    n = new THREE.Vector3(), edge = new THREE.Vector3(), world = new THREE.Matrix4(), instance = new THREE.Matrix4();
  root.updateMatrixWorld(true);
  root.traverse((object) => {
    if (!object.isMesh || !object.geometry?.attributes?.position || !shown(object)) return;
    const geometry = object.geometry, position = geometry.attributes.position, index = geometry.index,
      count = index ? index.count : position.count, owner = label(object);
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    const groups = geometry.groups.length && Array.isArray(object.material) ? geometry.groups
      : [{ start: 0, count, materialIndex: 0 }];
    const at = (j) => index ? index.getX(j) : j;
    for (let k = 0; k < (object.isInstancedMesh ? object.count : 1); k++) {
      world.copy(object.matrixWorld);
      if (object.isInstancedMesh) world.multiply(object.getMatrixAt(k, instance));
      for (const group of groups) {
        const m = materials[group.materialIndex];
        if (!m || m.visible === false || m.colorWrite === false) continue;
        const drawn = !m.polygonOffset && m.depthTest !== false;
        const sides = m.side === THREE.DoubleSide ? [1, -1] : m.side === THREE.BackSide ? [-1] : [1];
        // Three intersects each material group with the active range. Near
        // and distant terrain share an index buffer and never draw together.
        const range = geometry.drawRange;
        const start = Math.max(group.start, range.start);
        const end = Math.min(count, group.start + group.count, range.start + range.count);
        for (let i = start; i + 2 < end; i += 3) {
          a.fromBufferAttribute(position, at(i)).applyMatrix4(world);
          b.fromBufferAttribute(position, at(i + 1)).applyMatrix4(world);
          c.fromBufferAttribute(position, at(i + 2)).applyMatrix4(world);
          n.subVectors(c, b).cross(edge.subVectors(a, b));
          if (n.length() < 2 * AREA) continue;
          n.normalize();
          const tri = points.length / 9;
          points.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
          if (!drawn) continue;
          for (const side of sides) {
            const normal = n.clone().multiplyScalar(side);
            if (normal.y < -0.5) continue;
            faces.push({ id: faces.length, tri, normal, d: normal.dot(a), owner, material: m });
          }
        }
      }
    }
  });
  return { faces, points };
}
const corner = (points, tri, k) => new THREE.Vector3(points[tri * 9 + k * 3], points[tri * 9 + k * 3 + 1], points[tri * 9 + k * 3 + 2]);

// Covered: a ray from just in front of the overlap, out along its normal,
// first meets a face turned the same way: it starts inside a solid standing on
// the overlap (a wall top under its cap). One pass over every triangle for
// all the rays of a map.
function covered(points, rays) {
  const near = rays.map(() => ({ t: COVER, out: false })), o = new THREE.Vector3(), a = new THREE.Vector3(),
    b = new THREE.Vector3(), c = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3(),
    p = new THREE.Vector3(), q = new THREE.Vector3(), t0 = new THREE.Vector3();
  const lo = rays.map((r) => r.from.clone().min(r.from.clone().addScaledVector(r.dir, COVER))),
    hi = rays.map((r) => r.from.clone().max(r.from.clone().addScaledVector(r.dir, COVER)));
  // Rays in 2 m ground cells: a triangle tries only the rays in its cells.
  const cells = new Map(), cell = (x, z) => `${x},${z}`;
  rays.forEach((_, r) => {
    for (let x = Math.floor(lo[r].x / 2); x <= Math.floor(hi[r].x / 2); x++)
      for (let z = Math.floor(lo[r].z / 2); z <= Math.floor(hi[r].z / 2); z++) {
        if (!cells.has(cell(x, z))) cells.set(cell(x, z), []);
        cells.get(cell(x, z)).push(r);
      }
  });
  const all = rays.map((_, r) => r), nearby = new Set();
  for (let tri = 0; tri < points.length / 9; tri++) {
    const i = tri * 9;
    a.set(points[i], points[i + 1], points[i + 2]); b.set(points[i + 3], points[i + 4], points[i + 5]); c.set(points[i + 6], points[i + 7], points[i + 8]);
    const minX = Math.min(a.x, b.x, c.x), maxX = Math.max(a.x, b.x, c.x), minY = Math.min(a.y, b.y, c.y), maxY = Math.max(a.y, b.y, c.y),
      minZ = Math.min(a.z, b.z, c.z), maxZ = Math.max(a.z, b.z, c.z);
    const x0 = Math.floor(minX / 2), x1 = Math.floor(maxX / 2), z0 = Math.floor(minZ / 2), z1 = Math.floor(maxZ / 2);
    let tries = all;
    if ((x1 - x0 + 1) * (z1 - z0 + 1) <= cells.size) {
      nearby.clear();
      for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) for (const r of cells.get(cell(x, z)) || []) nearby.add(r);
      tries = nearby;
    }
    for (const r of tries) {
      if (maxX < lo[r].x || minX > hi[r].x || maxY < lo[r].y || minY > hi[r].y || maxZ < lo[r].z || minZ > hi[r].z) continue;
      const { from, dir } = rays[r];
      e1.subVectors(b, a); e2.subVectors(c, a); p.crossVectors(dir, e2);
      const det = e1.dot(p);
      if (Math.abs(det) < 1e-12) continue;
      t0.subVectors(from, a);
      const u = t0.dot(p) / det;
      if (u < 0 || u > 1) continue;
      q.crossVectors(t0, e1);
      const v = dir.dot(q) / det, t = e2.dot(q) / det;
      if (v < 0 || u + v > 1 || t <= 0 || t >= near[r].t) continue;
      o.crossVectors(e1, e2);
      near[r] = { t, out: o.dot(dir) > 0 };
    }
  }
  return near.map((hit) => hit.out);
}

// The polygon two convex polygons share (Sutherland-Hodgman clip).
const signedArea = (p) => p.reduce((s, q, i) => s + q[0] * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * q[1], 0) / 2;
function overlap(subject, clip) {
  const so = Math.sign(signedArea(clip));
  let out = subject;
  for (let i = 0; i < clip.length && out.length; i++) {
    const p = clip[i], q = clip[(i + 1) % clip.length];
    const side = (r) => so * ((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
    const cut = (r, s) => { const t = side(r) / (side(r) - side(s)); return [r[0] + t * (s[0] - r[0]), r[1] + t * (s[1] - r[1])]; };
    const input = out;
    out = [];
    for (let j = 0; j < input.length; j++) {
      const r = input[j], s = input[(j + 1) % input.length];
      if (side(s) > 1e-9) { if (side(r) <= 1e-9) out.push(cut(r, s)); out.push(s); }
      else if (side(r) > 1e-9) out.push(cut(r, s));
    }
  }
  return out.length < 3 ? null : out;
}

// The same two adjacent plane buckets per face, built one direction at
// a time. A natural landscape has millions of unique planes. Keeping two
// concatenated keys and two lists for every triangle exhausts Node's heap.
// Preserve traversal order inside each bucket (the first face sets its basis).
function* planeBuckets(faces) {
  const directions = new Map();
  for (const face of faces) {
    const n = face.normal;
    // Unit normal components quantize to [-50, 50], so base 101 is injective.
    const key = (Math.round(n.x * 50) * 101 + Math.round(n.y * 50)) * 101 + Math.round(n.z * 50);
    let group = directions.get(key);
    if (!group) directions.set(key, group = []);
    group.push(face);
  }
  for (const group of directions.values()) {
    if (group.length < 2) continue;
    const buckets = new Map();
    for (const f of group) {
      const slab = Math.floor(f.d / PLANE);
      for (let offset = 0; offset <= 1; offset++) {
        const s = slab + offset;
        const current = buckets.get(s);
        if (!current) buckets.set(s, f);
        else if (Array.isArray(current)) current.push(f);
        else buckets.set(s, [current, f]);
      }
    }
    for (const list of buckets.values()) if (Array.isArray(list)) yield list;
  }
}

// Overlaps in plain sight, grouped by the two meshes that own them.
export function coplanarFaces(root) {
  const { faces, points } = collect(root);
  const candidates = [], seen = new Set();
  for (const list of planeBuckets(faces)) {
    // One 2D frame per bucket.
    const normal = list[0].normal, u = new THREE.Vector3(Math.abs(normal.y) < 0.9 ? 0 : 1, Math.abs(normal.y) < 0.9 ? 1 : 0, 0).cross(normal).normalize(),
      v = new THREE.Vector3().crossVectors(normal, u);
    const flat = list.map((f) => {
      const pts = [0, 1, 2].map((k) => corner(points, f.tri, k)).map((p) => [p.dot(u), p.dot(v)]);
      return { f, pts, lo: Math.min(...pts.map((p) => p[0])), hi: Math.max(...pts.map((p) => p[0])),
        vlo: Math.min(...pts.map((p) => p[1])), vhi: Math.max(...pts.map((p) => p[1])) };
    }).sort((x, y) => x.lo - y.lo);
    for (let i = 0; i < flat.length; i++) {
      const A = flat[i];
      for (let j = i + 1; j < flat.length && flat[j].lo < A.hi - 1e-6; j++) {
        const B = flat[j];
        if (B.vlo >= A.vhi - 1e-6 || A.vlo >= B.vhi - 1e-6) continue;
        if (A.f.normal.dot(B.f.normal) < NORMAL) continue;
        if (A.f.material === B.f.material && !A.f.material.map) continue;
        const id = A.f.id < B.f.id ? `${A.f.id}~${B.f.id}` : `${B.f.id}~${A.f.id}`;
        if (seen.has(id)) continue;
        seen.add(id);
        const shared = overlap(A.pts, B.pts), area = shared ? Math.abs(signedArea(shared)) : 0;
        if (area < AREA) continue;
        // The gap between the two faces where they overlap, along the bucket
        // normal. Plane offsets at the world origin can hide a gap of
        // several millimetres on a slightly tilted panel metres away.
        const height = (f, p) => {
          const base = u.clone().multiplyScalar(p[0]).addScaledVector(v, p[1]);
          return (f.d - f.normal.dot(base)) / f.normal.dot(normal);
        };
        if (shared.some((p) => Math.abs(height(A.f, p) - height(B.f, p)) >= PLANE)) continue;
        const mid = shared.reduce((s, p) => [s[0] + p[0] / shared.length, s[1] + p[1] / shared.length], [0, 0]);
        const lift = (p) => normal.clone().multiplyScalar(A.f.d + 0.002).addScaledVector(u, p[0]).addScaledVector(v, p[1]);
        candidates.push({ A: A.f, B: B.f, area, rays: [mid, ...shared.map((p) => [p[0] * 0.9 + mid[0] * 0.1, p[1] * 0.9 + mid[1] * 0.1])]
          .map((p) => ({ from: lift(p), dir: normal })) });
      }
    }
  }
  // An overlap counts unless every ray from it starts inside a solid.
  const rays = candidates.flatMap((x) => x.rays), inside = covered(points, rays), found = new Map();
  let r = 0;
  for (const x of candidates) {
    const hidden = inside.slice(r, r += x.rays.length).every(Boolean);
    if (hidden) continue;
    const owners = [x.A.owner, x.B.owner].sort().join("  vs  ");
    const tri = (f) => [0, 1, 2].map((k) => corner(points, f.tri, k)).map((p) => p.toArray().map((v) => v.toFixed(3)).join(",")).join(" ");
    const entry = found.get(owners) ?? { owners, area: 0, count: 0, at: x.rays[0].from, normal: x.A.normal, tris: `${tri(x.A)} | ${tri(x.B)}` };
    entry.area += x.area;
    entry.count++;
    found.set(owners, entry);
  }
  return [...found.values()].sort((x, y) => y.area - x.area);
}

// The same surface in alternate ranges must still fail if both are drawn.
{
  const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const ids = [...geo.index.array];
  geo.setIndex([...ids, ...ids]);
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: new THREE.Texture() }));
  assert.ok(coplanarFaces(mesh).length);
  for (const start of [0, ids.length]) {
    geo.setDrawRange(start, ids.length);
    assert.deepEqual(coplanarFaces(mesh), []);
  }
}

// Check the actual textured batches even for buildings omitted by a seed.
// The moving door and the folded metal in a wreck draw independently.
const { fortification } = await import("../../dist/js/view/world/geometry/props.js");

// A taller roof must still seat on both faces and both returns. Check
// actual painted geometry, including the inside of the roller head.
function joints(building,kind,w,d,h) {
  building.updateMatrixWorld(true);
  const meshes=building.getObjectsByProperty("isMesh",true).filter(m=>shown(m));
  const ray=new THREE.Raycaster();
  const reaches=(x,y,z,dx,dz,limit)=>{
    ray.set(new THREE.Vector3(x,y,z),new THREE.Vector3(dx,0,dz));
    ray.far=limit;
    return ray.intersectObjects(meshes,false).length>0;
  };
  const label=[kind,w,d,h].join(" ");
  if(kind==="guardDeck") {
    for(const s of [-1,1]) for(let y=2.13;y<h-.69;y+=.241)
      assert.ok(reaches(1.739*s,y,2.1,0,-1,.6),label+" has an unbroken support at "+y);
    return;
  }
  if(kind!=="barracks" && kind!=="service" && kind!=="booth") return;
  for(const s of [-1,1]) for(const y of [h-.895,h-.953]) for(let i=-6;i<=6;i++) {
    const u=i*(w-.721)/12, v=i*(d-.701)/12;
    assert.ok(reaches(u,y,s*(d/2+1),0,-s,1.684),label+" open front or back");
    assert.ok(reaches(s*(w/2+1),y,v,-s,0,1.684),label+" open side");
  }
  if(kind!=="barracks") return;
  const n=w>11 ? 3:2, pitch=(w-2.774)/n;
  for(let i=0;i<n;i++) for(const y of [1.106,1.733,2.481]) for(let j=0;j<12;j++) {
    const u=.521+j*(pitch-.683)/11;
    if(Math.abs(u-pitch*.5-.702)<.081) continue;
    const x=-w*.5+.471+pitch*i+u;
    assert.ok(!reaches(x,y,d/2+1,0,-1,1.72),label+" trim across throw opening");
  }
}

const sizes = {
  barracks: [[8,4,4.05], [10,4,4.05], [10,6,4.05], [12,6,4.05],
    [10,6,4.05,"kit"], [12,6,4.05,"kit"], [12,6,4.05,"mess"], [12,6,4.05,"galley"],
    [10,6,4.45,"kit"], [12,6,4.45,"kit"], [12,6,4.29,"mess"], [12,6,4.65,"galley"]],
  service: [[8,4,4.9], [8,6,4.9], [10,6,4.9], [12,6,4.9], [8,6,4.9,"radio"], [10,6,4.9,"radio"],
    [8,6,5.6], [10,6,5.6], [12,6,5.6]],
  command: [[14,8,8.14]], forkRelay: [[4,4,11.28]], guardDeck: [[4,4,6.28],[4,4,8.6],[4,4,9.6]],
  inspection: [[8,6,16.2]], timberBay: [[6,2.24,2.21]], penstocks: [[6,2.4,2.45]], spools: [[6,2.1,2.25]],
  powerTrailer: [[4.4,2.18,2.44]], newsprint: [[6,2.13,2.28]],
  barrier: [[8,.54,1.23],[6,.54,1.23]], transfer: [[4,4,3.97]], derrick: [[4,4,5.04]],
  revetment: [[2,1.32,1.05],[4,1.32,1.05],[6,1.32,2.8],[10,1.32,2.8]],
  hall: [[6,4,9.8], [6,6,5.7], [8,4,6.4], [8,6,9.8], [8,8,5.7], [12,6,9.8]],
  chimneys: [[4,4,18], [6,6,18]], bastion: [[4,4,6.2], [8,8,9.6]],
  gatehouse: [[4,4,7.5], [6,6,7.5], [8,6,7.5]],
  curtain: [[2,2,3.9], [6,2,3.9], [16,2,3.9], [2,12,3.9], [8,2,4.8], [2,10,4.8]],
  lookout: [[2,2,6.5], [4,4,6.5]], bunker: [[6,4,2.8]], booth: [[4,4,3.32],[4,4,3.32,"scale"]],
  skid: [[2,2,2.17], [4,2,2.17], [6,2,2.17], [8,2,2.17]], silo: [[2,2,4.2], [2,2,6.5]],
};
for (const [kind, variants] of Object.entries(sizes)) for (const [w,d,height,room] of variants) {
  const scene = new THREE.Group(), breakable = { collapse: "building" };
  if (kind === "barrier") breakable.collapse = "arm";
  if (kind === "barracks") breakable.door = { u: w / 2 - 1.355, v: d / 2 };
  const building = fortification(scene, { kind, w, d, height, room, x: 0, z: 0, breakable }, 0, () => 0);
  const check = state => {
    const label = [kind, w, d, height, room, state].join(" ");
    assert.ok(building.getObjectsByProperty("isMesh", true).some(part => shown(part) && part.material.map), label);
    assert.deepEqual(coplanarFaces(scene), [], label);
  };
  check("intact");
  joints(building,kind,w,d,height);
  if (breakable.door) {
    building.openDoor(3);
    building.advanceDoor(.85);
    check("open");
  }
  building.fallApart(1);
  building.advanceFall(5);
  check("ruins");
  assert.equal(building.advanceFall(5),false,"rubble is retired at ten seconds");
}

// The end boards and ratchets of an L-shaped load must clear each other
// across a grade, as they do at the workshop in the press field.
{
  const yard = new THREE.Group();
  for (const [x,z,w,y] of [[-3,0,8,0], [0,2,2,-.03], [0,4,2,0]])
    fortification(yard, { kind: "skid", x, z, w, d: 2, height: 2.17 }, y, () => 0);
  assert.deepEqual(coplanarFaces(yard), []);
}

// A generated field carries two objectives. Exercise all five shells,
// including the folded counters and the moving equipment in its cradle.
{
  const { FIELD_JOBS } = await import("../../dist/js/content/campaign/field-jobs.js");
  const { createRiverWaves } = await import("../../dist/js/view/world/river-water.js");
  const { eldmart } = await import("../../dist/js/view/world/eldmart.js");
  const { fieldStall: press, radioDesk: relay } = await import("../../dist/js/view/world/field-stalls.js");
  const { millWorks: mill } = await import("../../dist/js/view/world/mill-waterworks.js");
  const { statueWorkshop: statue } = await import("../../dist/js/view/world/statue-workshop.js");
  for(const [id,build] of Object.entries({eldmart,press,relay,mill,statue})) {
    const spec = FIELD_JOBS.find(job => job.id === id);
    const [kind,x,z,w,d,height] = spec.site.blocks[0];
    const scene = new THREE.Group();
    const base = build(scene,{kind,x,z,w,d,height},0,spec.work.cargo??true,{x:0,z:0},
      {h:()=>0,waves:createRiverWaves(),data:{animated:[]}});
    assert.deepEqual(coplanarFaces(scene), [], id+" at rest");
    if(id==="press") {
      // The bundle goes all the way into the open throat of the pressure
      // pipe. The mast is still solid on the courses above and below.
      const { NEWS_TOWER:t } = await import("../../dist/js/content/campaign/field-jobs.js");
      const steel=base.children.filter(o=>o.isMesh && shown(o));
      const probe = new THREE.Raycaster();
      probe.far=1.86;
      for(const u of [-.611,0,.611]) for(const [y,solid] of [[.421,true],[.555,false],[.942,false],[1.441,true]]) {
        probe.set(new THREE.Vector3(t.x+u,t.roof+y,t.z+1.911),new THREE.Vector3(0,0,-1));
        assert.equal(probe.intersectObjects(steel,false).length>0,solid,"press intake "+u+","+y);
      }
    }
  }
}

const only = process.argv[2];
const seed = process.argv[3] === undefined ? undefined : Number(process.argv[3]);
if (seed !== undefined && !Number.isSafeInteger(seed)) throw new Error("Expected an integer map seed");
const maps = Object.entries(MAP_FACTORIES).map(([id, f]) => [id, f.create])
  .filter(([id]) => !only || id === only);
assert.ok(maps.length, "unknown TPS map " + only);
// Keep both the task generator and a reproducible workshop and barracks field.
if (!only) maps.push(["fortress + market", () => MAP_FACTORIES["shoulder-random"].create({ seed: 42, job: "press" })]);
let failures = 0;
for (const [id, create] of maps) {
  const map = create({ seed: seed ?? 79, job: process.argv[4] });
  const generated = map.mapDocument?.generator?.seed;
  const pairs = coplanarFaces(map.root);
  failures += pairs.length;
  console.log(`${pairs.length ? "FAIL" : "ok  "} ${id}: ${pairs.length} coplanar overlap(s)` +
    (generated == null ? "" : ` (seed ${generated})`));
  const xyz = (p) => p.toArray().map((value) => value.toFixed(2)).join(",");
  for (const p of pairs.slice(0, 80)) {
    console.log(`   ${(p.area * 1e4).toFixed(1)} cm² x${p.count} at ${xyz(p.at)} n ${xyz(p.normal)}  ${p.owners}`);
    if (process.env.TRIS) console.log(`      ${p.tris}`);
  }
}
if (failures) { console.error(`${failures} coplanar face overlap(s): they z-fight in game`); process.exitCode = 1; }
else console.log("no coplanar faces on any map");
