import { rulesOf } from "../../content/games/rules-of.js";
import { SUPPORT_POD } from "../../content/combat/support-pod.js";
import { farHills } from "./geometry/far-hills.js";
import * as THREE from "three";
import { createRiverWater, createRiverWaves } from "./river-water.js";
import { RiverLandscape } from "./river-landscape.js";
import { FIELD_JOBS } from "../../content/campaign/field-jobs.js";
import { eldmart } from "./eldmart.js";
import { fieldStall, radioDesk, substation } from "./field-stalls.js";
import { statueWorkshop } from "./statue-workshop.js";
import { millWorks } from "./mill-waterworks.js";
import { bakeShoreHeights } from "../../engine/render/water/shore-heights.js";
import { triangleSet } from "../game/roof-data.js";
import { compileStaticWorld } from "./static-world.js";
import { addGroundCover } from "./ground-cover.js";
import { hardstand } from "./geometry/yard-paving.js";
import { builtGround } from "../../content/maps/ground-cover-rules.js";
import { modelProp } from "./model-props.js";
import { random } from "../../engine/lib/math/scalar.js";
import { walkHulls } from "../../engine/lib/geometry/hull-points.js";
import { stationShell } from "./geometry/station-roofs.js";
import { repairSolids } from "./geometry/repair-hull.js";
import { pathMaterial, padMaterial, textured } from "../../engine/world/materials.js";
import { box, bridge, terrain, ribbon, crate, fortification, formation, treeBatch, rock, rockBatch, sandbags, fence } from "./geometry.js";
import { fieldWaterLevel, fieldWater, fieldHeight, fieldTrees, createFieldData, collidersRecords, levelled, lineLevel, stoneRecords, stoneFoot, stoneTall } from "../../content/maps/map-field-rules.js";
import { bridgeRecords, bridgeRailings, bridgeSize } from "../../content/maps/bridge-rules.js";
import { outdoorLayout } from "../../rules/world/outdoor-document.js";
import { outdoorElements } from "./outdoor-elements.js";
import { gridHeight } from "../../engine/world/height-grid.js";
import { FLOOR_LIFT } from "../../engine/world/world-query-rules.js";
import { STONE_TOP } from "../../content/maps/geometry/landscape-rules.js";
import { readPaint, paintedAt } from "../../engine/world/paint-grid.js";

// An open field: every part of it comes from its map document (the height
// grid and painted tiles of the ground, rivers (each a water line, deep or
// shallow), roads, bridges, blocks (walls, containers, stones, woods,
// sandbags, fences),
// loot...). only (a Set of ids): just those elements (the map
// editor swaps them in).
// Both rock meshes use non-indexed triangles. Read the rendered transform
// once, relative to the collider. Client-side aim in a worker raid has no Jolt.
function rockSurface(record, geometry, matrix, ground) {
  const local = new THREE.Matrix4().makeRotationY(record.angle || 0)
    .setPosition(record.x, record.minY + record.height / 2, record.z).invert().multiply(matrix);
  record.triangles = geometry.attributes.position.clone().applyMatrix4(local).array;
  // Same lower bound as the upright body in WorldQueryRules.canStand.
  record.walkHulls = walkHulls(record, geometry.userData.pieceFaces, (x, z) => ground(x, z) + FLOOR_LIFT + .1);
}

// What stands on a block, by its look: draw() its objects; solid: the kind
// of the block's own box collider (none: the look brings its own colliders).
// A box stands turned as the block; a tall one hides what is behind it.
const upright = (made, r) => { made.rotation.y = r.rotation || 0; made.userData.occluder = r.height > 1.4; return made; };
const structure = { solid: "wall", draw: ({ root, r, y, h }) => upright(fortification(root, r, y, h), r) };
const worksite = make => ({ solid:"wall", draw:ctx=>{
  const { root, r, y, mission }=ctx, spec=FIELD_JOBS.find(job=>job.site.blocks[0][0]===r.kind);
  const task=mission?.second?.job===spec.id ? mission.second : mission;
  return make(root,r,y,spec.work.cargo,task?.origin ?? r,ctx,task?.warp);
} });
const BLOCK_LOOKS = {
  market: worksite(eldmart), press: worksite(fieldStall), substation: { solid: "wall", draw: ({root,r,y}) => substation(root,r,y) },
  workshop: worksite(statueWorkshop),
  fixture: { solid: "wall" }, // Part of the workshop model, a separate solid.
  waterworks: worksite(millWorks),
  relay: { solid: "wall", draw: ({root,r,y,mission}) => radioDesk(root,r,y,!!mission?.job) },
  barracks: structure, service: structure, booth: structure, skid: structure,
  inspection: structure, timberBay: structure, penstocks: structure, spools: structure,
  powerTrailer: structure, newsprint: structure,
  command: structure, forkRelay: structure, guardDeck: structure, barrier: structure, revetment: structure, transfer: structure, derrick: structure,
  curtain: structure, bastion: structure, hall: structure, gatehouse: structure, chimneys: structure,
  earthwork: structure, rampart: structure, lookout: structure, silo: structure, beacon: structure, bunker: structure, depot: structure,
  supply: { solid: "wall", draw: ({ root, r, y }) => {
    const made = crate(root, r.x, y, r.z, "military", r.w);
    made.scale.set(1, r.height / (.83 * r.w), r.d / (.84 * r.w));
    delete made.userData.collider; // The field block supplies the exact box.
    return upright(made, r);
  } },
  logs: { solid: "wall", draw: ({ root, r, y }) => upright(box(root, r.x, y + r.height / 2, r.z, r.w, r.height, r.d, textured("#8a6f4c", "plank", 2), 0.08), r) },
  wall: { solid: "wall", draw: ({ root, r, y }) => upright(box(root, r.x, y + r.height / 2, r.z, r.w, r.height, r.d, r.color ?? "#9b988c"), r) },
  container: { solid: "wall", draw: ({ root, r, y }) => upright(box(root, r.x, y + r.height / 2, r.z, r.w, r.height, r.d, r.color ?? "#4f7a8c", 0.05), r) },
  // A mound of stones over the block (a cliff face, an outcrop).
  cliff: { draw: ({ root, r, rng, h, y, colliders }) => {
    const [record] = collidersRecords(r.x, r.z, r.w, r.d, r.height, "rock", r.rotation || 0, y);
    colliders.push(record);
    if (r.formation) {
      const made = upright(formation(root, r, rng, y), r);
      // Enclose the buried edge too, exposed when the ground slopes away.
      record.minY += made.geometry.boundingBox.min.y * r.height;
      record.height = y + r.height - record.minY;
      made.updateMatrix();
      rockSurface(record, made.geometry, made.matrix, h);
      return made;
    }
    const n = Math.max(3, Math.round(r.w * r.d / 5)), group = new THREE.Group();
    root.add(group);
    for (let i = 0; i < n; i++) {
      const x = r.x + (rng() - 0.5) * r.w * 0.75, z = r.z + (rng() - 0.5) * r.d * 0.75, size = Math.min(r.w, r.d) * (0.35 + rng() * 0.2);
      const stone = rock(group, x, r.y ?? h(x, z) - 0.5, z, size, r.color ?? "#8d9486");
      stone.scale.y = Math.max(1, r.height / (size * 1.3));
      delete stone.userData.collider;
    }
    return group;
  } },
  // A sandbag wall of the block's size: cover (rules/combat/cover.js), as on every map.
  sandbags: { solid: "cover", draw: ({ root, r, y }) => {
    const wall = sandbags(root, r.x, r.z, 5, r.rotation || 0, { w: r.w, d: r.d, height: r.height });
    wall.position.y = y;
    return wall;
  } },
  // A fence along the block's width: stops walking, seen and shot through.
  fence: { solid: "fence", draw: ({ root, r, y, h }) => {
    const a = r.rotation || 0, dx = Math.cos(a) * r.w / 2, dz = -Math.sin(a) * r.w / 2;
    const made = fence(root, [r.x - dx, r.z - dz], [r.x + dx, r.z + dz], r.wire ? "mesh" : "wood");
    // The block owns the sole collider. The generic fence has a second,
    // shorter walking box for standalone map props.
    delete made.userData.collider;
    made.position.y = y;
    if (r.wire) {
      const slope=(h(r.x+dx,r.z+dz)-h(r.x-dx,r.z-dz))/r.w;
      // Raise each point by its run along the grade. Rotating the frame
      // made adjacent posts lean into one another at the crown of a hill.
      made.updateMatrix();
      made.matrixAutoUpdate=false;
      made.matrix.elements[1]=slope;
      // Rest on the uphill side of the bent foot. The terrain can rise
      // sharply across the panel even when the fence run itself is level.
      const fall=side=>{
        let rise=-Infinity;
        for (const u of [-.91,0,.91]) for (const reach of [1.12,2.08]) {
          const x=r.x+dx*u+Math.sin(a)*reach*side, z=r.z+dz*u+Math.cos(a)*reach*side;
          rise=Math.max(rise,(h(x,z)-y-u*slope*r.w/2)/reach);
        }
        return Math.atan(rise);
      };
      made.bank=[fall(-1),fall(1)];
    }
    return made;
  } },
  // Stones where the block's parts ([[x, z, size, height, turn, solid, y], ...])
  // say, each at its y or on the ground there.
  stones: { draw: ({ root, r, h, surfaces, under, colliders, banks }) => {
    const visible = [], records = stoneRecords(r.parts, h);
    let next = 0;
    for (const part of r.parts ?? []) {
      const [x, z, size, height, turn, solid] = part;
      const y = stoneFoot(part, h), tall = stoneTall(size, height);
      // Some decorative shelves sit entirely inside the earth after grading.
      // Their flat crowns can meet its lid (seed 773104630). Allow for cm rounding.
      if (r.formation && !solid && y + STONE_TOP * size * tall <= under + .01) continue;
      banks?.rock(x, y, z, size, STONE_TOP * size * tall);
      visible.push({ x, y, z, s: size, turn, tall, collider: solid ? records[next++] : null });
    }
    const batch = rockBatch(root, visible, r.color ?? "#8d9486", r.formation, !!surfaces);
    if (!records.length) return;
    const transform = new THREE.Matrix4();
    visible.forEach(({ collider }, i) => {
      if (!collider) return;
      batch.getMatrixAt(i, transform);
      rockSurface(collider, batch.geometry, transform, h);
    });
    colliders.push(...records);
  } },
};

// Whether a box [x0, x1] x [z0, z1] comes within `reach` of a line's segments.
const nearLine = (p, reach) => (x0, x1, z0, z1) => {
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, r = reach + Math.hypot(x1 - x0, z1 - z0) / 2;
  for (let k = 1; k < p.length; k++) {
    const [ax, az] = p[k - 1], dx = p[k][0] - ax, dz = p[k][1] - az, l = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((cx - ax) * dx + (cz - az) * dz) / l));
    if (Math.hypot(cx - ax - dx * t, cz - az - dz * t) < r) return true;
  }
  return false;
};

export function createField(value, { only } = {}) {
  const layout = outdoorLayout(value), { doc } = layout, T = doc.terrain;
  const root = new THREE.Group(), colliders = [], loot = [];
  // Lines drawn through their points as curves (roads and water alike).
  // A levelled water line's surface heights ride along as y. A closed line
  // (a ring round the land) keeps its own points: every water test reads its
  // segments, and a 600 m ring curved every 1.4 m made those 30 times slower.
  const closedLine = (p) => p.length > 2 && p[0][0] === p.at(-1)[0] && p[0][1] === p.at(-1)[1];
  const curved = (p) => {
    if (p.length < 3 || closedLine(p)) return p;
    const curve = new THREE.CatmullRomCurve3(p.map(([x, z, y = 0]) => new THREE.Vector3(x, y, z)), false, "centripetal", 0.12);
    return curve.getPoints(Math.ceil(curve.getLength() / 1.4)).map((q) => levelled(p) ? [q.x, q.z, q.y] : [q.x, q.z]);
  };
  const waters = layout.rivers.map((r) => ({ p: curved(r.points.map((q) => Number.isFinite(q.y) ? [q.x, q.z, q.y] : [q.x, q.z])), w: r.water ?? r.w,
    shallow: Boolean(r.shallow), ...(r.deep !== undefined && { deep: r.deep }) }));
  const water = fieldWater(waters);
  const seaRadius = !T.outskirts && T.heights ? Math.min(doc.width, doc.depth) * .5 : 0;
  const atSea = line => seaRadius && closedLine(line.p) && line.p.some(([x, z]) => Math.hypot(x,z) > seaRadius * .76);
  const coast = waters.find(line => atSea(line) && levelled(line.p));
  // Top of the earth block at the field's sides, at least half a metre below the grid.
  const under = Math.min(-3, (T.heights?.values ?? []).reduce((low, y) => Math.min(low, y), 0) - 0.5);
  const h = fieldHeight(T.heights, doc.width, doc.depth, water.bed, T.outskirts ?? 0, T.resolution);
  const data = {
    root, buildings: [], mapDocument: doc,
    ...createFieldData(doc, h, water, { colliders, loot, exits: layout.exits, landmarks: layout.landmarks, patrols: layout.patrols }),
  };
  data.paths = layout.roads;
  data.clearings = layout.clearings;
  // Levelled sheets of one level may overlap (two lakes side by side): each
  // lies 1 mm over the one before it, as fieldWaterLevel sets the others.
  const sheetLevel = (level, i) => typeof level === "number" ? level + (i + 1) * 0.001 : (x, z) => level(x, z) + (i + 1) * 0.001;
  // No grass tufts in water.
  data.groundCoverHoles = [{ at: (x, z) => water.deepAt(x, z, 1) || water.shallowAt(x, z, 1) }];
  const banks = !only && waters.length && T.riverShore !== "ribbon" ? new RiverLandscape() : null;
  const waves = createRiverWaves(banks, water.surfaceAt);
  if (waves.reflection) data.riverReflection = waves.reflection;
  const elements = outdoorElements(root, layout, {
    rivers: (river, i) => {
      const line = waters[i];
      // The ground under the water baked for its depth shading (data:
      // terrain.riverShore "ribbon" keeps the old look by the ribbon's edges).
      const xs = line.p.map((q) => q[0]), zs = line.p.map((q) => q[1]), m = line.w / 2 + 2;
      // The outer sea continues to the foothills. Beyond the metre grid
      // gridHeight returns zero, which would be dry land above a negative
      // sea level. Only the shoreline bake needs the submerged continuation.
      const sea = atSea(line);
      const bed = sea ? (x, z) =>
        Math.abs(x) > doc.width / 2 || Math.abs(z) > doc.depth / 2 ? under : h(x, z) : h;
      const shore = T.riverShore === "ribbon" ? null
        : bakeShoreHeights(bed, [Math.min(...xs) - m, Math.max(...xs) + m, Math.min(...zs) - m, Math.max(...zs) + m], { near: nearLine(line.p, m), texel: Math.max(0.5, line.w / 40) });
      const look = createRiverWater({ width: line.w, flow: line.shallow ? 0.5 : 0.9, waves, shore,
        ford: line.shallow, deep: line.deep, cut: !levelled(line.p), crossing: water.crossings[i],
        seaRadius: sea && coast && T.farHills?.rock ? seaRadius : 0 });
      // The sheet runs half a width past each end: the bed is round there
      // and the ground hides the corners.
      const past = (from, to) => { const l = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1; return [to[0] + (to[0] - from[0]) / l * line.w / 2, to[1] + (to[1] - from[1]) / l * line.w / 2]; };
      // A closed line runs on through its first point.
      const sheet = ribbon(root, closedLine(line.p) ? line.p : [past(line.p[1], line.p[0]), ...line.p, past(line.p.at(-2), line.p.at(-1))], line.w, look.material,
        levelled(line.p) ? sheetLevel(lineLevel(line.p), i) : fieldWaterLevel(i));
      sheet.name = "River water";
      sheet.userData.water = true;
      sheet.userData.shallowWater = line.shallow;
      // Cut into 64 m cells so the view culls what it does not see (static-terrain.js).
      sheet.userData.cellChunks = 64;
      look.attach(sheet);
      data.animated.push({ object: sheet, type: "water", step: look.step, dispose: look.dispose });
    },
    roads: (road, i) => {
      road.p = curved(road.p);
      const look = pathMaterial(layout.roadLooks[i].color ?? "#91856b", layout.roadLooks[i].tile ?? "tile_dirt_road");
      // A road stops at deep water and goes on beyond it; a ford carries it across.
      let section = [];
      for (const p of [...road.p, null]) {
        if (p && !water.deepAt(p[0], p[1], 1)) { section.push(p); continue; }
        if (section.length > 1) ribbon(root, section, road.w, look, h);
        section = [];
      }
    },
    pads: ({ x0, x1, z0, z1, tile }) => {
      data.groundCoverHoles.push({ x0, x1, z0, z1 });
      ribbon(root, [[x0, (z0 + z1) / 2], [x1, (z0 + z1) / 2]], z1 - z0, padMaterial(tile ?? "tile_yard_packed", z1 - z0, x1 - x0), (x, z) => h(x, z) + 0.03);
    },
    props: ([id, x, z, yaw]) => modelProp(root, id, x, h(x, z), z, yaw),
    blocks: (r) => {
      const y = r.y ?? h(r.x, r.z), rng = random(Math.round(r.x * 31 + r.z * 17) + 7);
      if (r.kind === "woods") { colliders.push(...woods(r, rng)); return; }
      const look = BLOCK_LOOKS[r.kind] ?? BLOCK_LOOKS.wall;
      const made = look.draw?.({ root, r, y, h, rng, surfaces: T.surfaces, under, colliders, mission: doc.mission, banks, waves, data });
      if (made?.userData.workLive) (data.worksites ??= {})[r.kind] = made.userData;
      if (look.solid) {
        const [solid] = collidersRecords(r.x, r.z, r.w, r.d, r.height, look.solid, r.rotation || 0, y);
        if (look.solid === "fence") solid.occludes = false;
        if (r.breakable && made) {
          solid.breakable = r.breakable;
          stationShell(solid,r.kind,r.room);
          made.userData.breakable = r.breakable.id;
          made.userData.destructible = true;
          // A fixed hideable uses its original instance matrix even after
          // the local transform changes. Hinges and flying panels move.
          if (made.fallApart) made.userData.liveMatrix = true;
        }
        colliders.push(solid);
        if (r.kind==="service" && r.w>=12) repairSolids(r,y,colliders);
      }
    },
    // A bridge where it stands, turned as placed, reaching dry ground on both
    // banks and sloping from one bank to the other: walkable over deep water.
    bridges: ({ x, z, rotation: a = 0, name, length }) => {
      const size = bridgeSize, half = length / 2, c = Math.cos(a) * half, s = Math.sin(a) * half;
      const from = h(x - c, z + s), rise = h(x + c, z - s) - from, deckY = from + rise / 2;
      banks?.bridge(x, deckY, z, length, size.width, a, rise);
      data.surfaces.push(...bridgeRecords(x, z, size.deck, deckY + size.top, length, a, rise));
      colliders.push(...bridgeRailings(x, z, deckY, length, a, rise));
      layout.landmarks.push({ x, z, name, kind: "bridge" });
      const made = bridge(root, { x, z, y: deckY, length: Math.hypot(length,rise), width: size.width, rot: a });
      made.rotation.set(0, a, Math.atan2(rise, length), "YZX");
      const deck=made.getObjectByName("road-bed");
      if (deck) {
        deck.updateWorldMatrix(true,false);
        (data.decks ??= []).push(triangleSet(deck,-1));
      }
      return made;
    },
    loot: ({ floor, bare, model, ...record }) => {
      if (rulesOf(data).lootEnabled === false) return;
      const y = h(record.x, record.z) + (floor ? 0.36 : 0);
      loot.push({ ...record, y });
      if (model) modelProp(root, model, record.x, y, record.z); else if (!bare) crate(root, record.x, y, record.z, record.container);
    },
  }, only, h);
  elements.finish();
  // Woods: trees seeded inside the block's round, away from water, roads,
  // clearings and whatever stands there. One group, so it swaps as one.
  function woods(r, rng) {
    const blocked = (x, z) => water.deepAt(x, z, 2) || water.shallowAt(x, z, 1.5) ||
      layout.clearings.some((c) => Math.hypot(x - c.x, z - c.z) < c.r) ||
      layout.roads.some((road) => road.p.some((p) => Math.hypot(x - p[0], z - p[1]) < road.w / 2 + 1.6)) ||
      layout.blocks.some((b) => b.kind !== "woods" && Math.abs(x - b.x) < b.w / 2 + 1.2 && Math.abs(z - b.z) < b.d / 2 + 1.2);
    const forest = fieldTrees(rng, [{ x: r.x, z: r.z, r: Math.min(r.w, r.d) / 2, ...(r.parts && { parts: r.parts }) }], h, blocked), group = new THREE.Group();
    group.position.set(r.x, 0, r.z);
    const local = (list) => list.map((t) => ({ ...t, x: t.x - r.x, z: t.z - r.z }));
    // Looks (landscape.js treeBatch): T.trees for the broadleaf, T.pines for
    // the pines: modelled crowns unless a map says "solid" (cones and faceted
    // balls) or "cards" (camera-facing leaf cards).
    treeBatch(group, local(forest.trees), T.pine ?? "#4d5b28", true, { distanceDetail: true, look: T.pines ?? "model" });
    treeBatch(group, local(forest.broadleaf), T.leaf ?? "#7a984d", false, { distanceDetail: true, look: T.trees ?? "model" });
    banks?.grove(forest.trees, true);
    banks?.grove(forest.broadleaf, false);
    root.add(group);
    return forest.colliders;
  }
  if (!only) {
    const pad = rulesOf(data).extraction;
    if (pad) for (const exit of data.exits) {
      // Leave the full mouth open. The console is on its northern lip.
      const x = exit.x, z = exit.z - (pad.portal ? pad.size * .5 + .72 : 0);
      const y = h(x, z);
      const w = .9, d = .55, height = .96;
      fortification(root, { kind: "terminal", x, z, w, d, height }, y);
      colliders.push(...collidersRecords(x, z, w, d, height, "furniture", 0, y));
    }
    const moisture = T.moisture && ((x, z) => gridHeight(T.moisture, doc.width, doc.depth, x, z) / 100);
    const ground = terrain(root, doc.width, doc.depth, h, T.color, T.seed, T.resolution, T.tile, T.paint, T.outskirts, moisture,
      T.surfaces && { ...T.surfaces, blocks: layout.blocks, cover: waves.reflection?.cover });
    banks?.bake(ground.geometry);
    const { pavedAt, reserved } = builtGround(layout.blocks,T.surfaces?.paving);
    if (T.surfaces?.paving) hardstand(root,root.userData.groundSurfaceHeight,T.surfaces.paving);
    if (T.farHills) farHills(root, T.farHills, T.color, coast?.p[0][2]);
    const painted = T.paint && readPaint(T.paint, doc.width, doc.depth);
    // Reuse the decoded cover mask. The draw layer asks only on a foot
    // plant. An unrecognised floor keeps its usual solid step.
    if (painted && T.surfaces) {
      const { yard, bank, trail } = T.surfaces;
      const steps = painted.tiles.map(tile => tile === yard || tile === bank || tile === trail ? "stepEarth" : "stepHard");
      data.stepAt = (x, z) => {
        if (water.shallowAt(x, z)) return "stepWater";
        if (pavedAt(x,z)) return "stepHard";
        const tile = paintedAt(painted, doc.width, doc.depth, x, z);
        return tile ? steps[tile - 1] : "stepGrass";
      };
    }
    if (painted) data.groundCoverHoles.push({ at: (x, z) => paintedAt(painted, doc.width, doc.depth, x, z) > 0 });
    box(root, 0, under - 5, 0, doc.width, 10, doc.depth, T.under, 0.3);
    if (doc.grass !== false) {
      // Reserve a strip across the station front for both packs, including
      // the overhang of the flower clusters beside the walking surface.
      for (const { x, z, rotation } of doc.supplySites ?? []) {
        const dx = 1 + SUPPORT_POD.reach * Math.abs(Math.cos(rotation));
        const dz = 1 + SUPPORT_POD.reach * Math.abs(Math.sin(rotation));
        data.groundCoverHoles.push({ x0: x - dx, x1: x + dx, z0: z - dz, z1: z + dz });
      }
      const inset = (T.grassInset ?? 0) * 2;
      addGroundCover({ ...data, reserved, ground: ground.geometry, width: data.width - inset, depth: data.depth - inset }, () => 1e9,
        { distanceDetail: true, allSides: rulesOf(data).thirdPerson, moisture,
          growth: moisture && painted && T.surfaces && { paint: painted, surfaces: T.surfaces, blocks: layout.blocks } });
    }
  }
  const animatedObjects = data.animated.map(a => a.object);
  for (const site of Object.values(data.worksites ?? {})) animatedObjects.push(site.workLive);
  const { market, substation: power } = data.worksites ?? {};
  if (market && power) {
    market.handles = power.handles;
    const counter = market.workUpdate;
    market.workUpdate = (...args) => { counter(...args); power.workUpdate(...args); };
  }
  compileStaticWorld({ root: data.root, height: data.height, buildings: data.buildings,
    animatedObjects, sceneryCellSize: 32, drawCell: doc.drawCell }, 2);
  return data;
}
