// The third-person game's generated field (user 2026-12-12: "replace the map
// auto-generation with that one"): the user's Helldivers-2 map generator
// (hd2/gen.js, adapted for this field) makes the map, this writes it as a
// field map document (view/world/map-field.js builds it as any field).
// What the generator decides stays: the 600 m world, its ground, sites,
// formations, trees, water, drop zone, extraction and objective.
// The generator places no enemies: its objective, fortress and outposts
// get guards once the walk grid is ready. PatrolWaves admits travelling
// squads during play, so they never occupy the field twice.
import { groundDistance } from "../../../engine/areas.js";
import { Field, walkGrid, distances } from "./field-kit.js";
import { clear, patrolGround } from "./field-checks.js";
import { guardArea } from "./site-guards.js";
import { placeSquads } from "./site-squads.js";
import { fieldCombat, HD2_LEVELS } from "./field-combat.js";
import { FIELD_FACTION, FIELD_FACTIONS } from "./factions/index.js";
import { LOOKS, FIELD_RADAR } from "./field-climate.js";
import { mapFor } from "../../campaign/definitions.js";
import { FIELD_JOBS } from "../../campaign/field-jobs.js";
import { generate, N } from "./hd2/gen.js";
import { STAMP_CELL } from "./hd2/stamps.js";
import { addFarHills, addSkyline } from "./field-edge.js";
import { at, zeroHeight, ground, stampParts, fieldStructure, formations, trees, stones, water, dirt } from "./hd2-field-parts.js";

// The generator's own defaults (its page: temperate, difficulty 5). The
// game has no planet or difficulty choice for this map yet. The difficulty is
// the raid's one (Helldivers 2's 1-10): the generator's and the units' (fieldCombat).
export const HD2_FIELD = Object.freeze({ planet: "temperate", difficulty: 5 });
// The game's looks (field-climate.js) by the generator's planet.
const LOOK = { temperate: "forest", desert: "rocks" };
const TRIES = 16;
const DRAW_CELL = 96; // m (trial, 2026-12-19)
const CIRCLE_CORNERS = 96; // of the mission circle's outline
const NAMES = { objective: "목표", fort: "요새" };
// The field's own palette and the two outdoor looks (field-climate.js).
// Pick a light without advancing the stream that lays out paths and props.
// A warm rim and a cool underside help read shapes against the horizon.
function lookOf(map, zero) {
  const { planet, seed, H, Wl, pal } = map;
  const { look } = LOOKS.find(l => l.theme === (LOOK[planet] ?? "forest")), { sceneLook } = look;
  const weather = (Math.imul(seed, 0x9e3779b1) >>> 0) / 4294967296;
  const dry = planet === "desert", warm = dry || (planet === "temperate" && weather > .68);
  const cloud = !warm && (planet === "frozen" || weather > .4);
  // Anchor the mist to inland ground rather than the sea bed or the camera.
  const land = [];
  for (let y = 40; y < N - 40; y += 10) for (let x = 40; x < N - 40; x += 10) {
    const k = y * N + x;
    if (Wl[k] <= H[k] && Math.hypot(x - N / 2, y - N / 2) <= map.oob.missionRadiusM) land.push(H[k]);
  }
  land.sort((a, b) => a - b);
  const low = (land[Math.floor(land.length * .43)] ?? zero) - zero;
  // Keep the horizon cool behind the field, including under warm light.
  // setSunHour warms shallow rays again. A high sun keeps white materials
  // readable, and leaves the warm accent for the edges of the clouds.
  // ELF 22 window and 37 sky. A low mist leaves the first foothills visible.
  const fog = dry ? "#e8c9a0" : cloud ? "#b9e2f6" : "#a2eaff";
  const light = dry ? "#fff2dc" : cloud ? "#f8fbff" : "#fffbf3";
  return { ...look, sky: dry || planet === "frozen" ? pal.sky : cloud ? "#89d8f7" : "#28d6fc", fog, sun: light, ambient: "#b8d8e0",
    sunOffset: warm ? [48, 64, -76] : cloud ? [-48, 78, -70] : [-76, 93, 38],
    cloudShadow: { ...look.cloudShadow, scale: 429, spread: 1610, cover: dry ? .16 : cloud ? .48 : .29,
      strength: cloud ? .25 : .21, soft: .17, height: 125, reach: 1280, rim: 21, bend: .16,
      light: dry ? "#fff2dc" : "#ffffff", shade: "#88cdf9" },
    sceneLook: { ...sceneLook, shadows: "#95b7d0", highlights: light, saturation: 1,
      air: { fog: cloud ? [25, 258] : warm ? [24, 308] : [22, 296], heightFog: [0, .021, .45],
        mist: [low + (cloud ? 5.5 : 3.8), 6, dry ? .24 : cloud ? 1 : .92],
        sky: { rise: cloud ? .55 : .49, deepen: cloud ? .84 : .94, glow: [.32, 7], tint: [.41, .85, 1] } },
      light: { sky: cloud ? "#c1e4ff" : "#a7cfff", bounce: dry ? "#7a6c4a" : "#e1e3f6",
        strength: cloud ? .66 : .64, sun: cloud ? 1.01 : 1.055, lift: .016, contrast: cloud ? .18 : .21,
        rigHighlights: cloud ? .76 : .92 },
      haze: { color: sceneLook.haze.color, opacity: 0, depth: [0, 1], edge: 0 } } };
}
// The map the generator makes from the seed, as made (for checks and drawings).
export function hd2Map(seed, options = HD2_FIELD) {
  return generate({ seed, planet: options.planet, difficulty: options.difficulty, preview: options.preview, objectiveStamp: options.objectiveStamp });
}

// The stamp owns the foundation. Write the actual fixtures before the final
// walk grid, including the working aisles. The same boxes reach Jolt.
function worksite(f, stamp, { site, work }) {
  const [x, z] = at(stamp.x0 + stamp.w, stamp.y0 + stamp.h + (site.offsetZ ?? 0));
  for (const [look, dx, dz, w, d, height, clearance] of site.blocks)
    f.add("block", x+dx, z+dz, { look,w,d,height, ...(clearance && { y:f.h(x,z)+clearance }) });
  for (const [look, dx, dz, w, d, h, turn] of site.stock ?? [])
    fieldStructure(f, look, x+dx, z+dz, w,d,h,(turn ?? 0)*Math.PI/2);
  const access = work.points.filter(p => !p.branch).map(p => [x+p.x,z+p.z]);
  let departure;
  if (work.cargo) {
    const { goods, dock, sweep, escape } = work.cargo;
    if (escape) {
      f.prop(escape.model,x+escape.x,z+escape.z);
      // The truck faces +z. Retrace the offset approach in reverse.
      const gate=stamp.gates.find(g=>g.dy>0);
      const lane=stamp.lanes?.find(([[,dz]])=>dz===stamp.h);
      if (lane) departure=lane.map(([dx,dz])=>({x:x+dx,z:z+dz})).reverse();
      else if (gate) {
        const [gx,gz]=at(gate.x,gate.y);
        departure=[{x:gx,z:gz}];
      }
    }
    access.push([x+dock.x,z+dock.z]);
    for (const g of goods)
      access.push(sweep ? [x+g.x+1.95,z+g.z] : [x+g.x,z+g.z+1.66]);
  }
  return { origin: { x, z }, panel: { x, z: z + site.panelZ }, departure,
    yard: work.cargo?.escape && { w: stamp.w * STAMP_CELL, d: stamp.h * STAMP_CELL },
    access,
    armorLane: site.armorLane?.map(([dx, dz]) => [x + dx, z + dz]) };
}

// The map as a field (field-kit.js): everything it places, its settings and
// the places a raid walks between.
function fieldOf(map, { id, faction, operation, job }) {
  const units = FIELD_FACTIONS[faction];
  if (!units) throw new Error(`hd2-field: no faction "${faction}"`);
  const zero = zeroHeight(map), look = lookOf(map, zero);
  const f = new Field({ id, name: "자동 생성 들판", subtitle: `PROCEDURAL / ${map.seed}`, seed: map.seed, width: N, depth: N, step: 1,
    description: "출격할 때마다 새로 만들어지는 들판입니다.", look });
  f.terrain.resolution = f.step;
  ground(f, map, zero);
  addFarHills(f, [[478, 52, 62], [571, 88, 73], [691, 135, 92]]);
  f.terrain.farHills.rock = look.cloudShadow.shade;
  water(f, map, zero);
  const [drop, extract, objective] = map.stamps;
  const fort = map.stamps.find(s => s.site?.kind === "fort");
  const tasks = job ? [[fort,job],[objective,FIELD_JOBS.find(j=>j.id===job.partner)]] : [];
  dirt(f, map, tasks);
  const { panel: relay, stations } = stampParts(f, map);
  formations(f, map, zero);
  trees(f, map);
  stones(f, map, zero);

  const sites = new Map();
  if (job) {
    for (const [s, spec] of tasks)
      sites.set(s, { ...worksite(f, s, spec), spec });
    const task = ({ spec, panel, origin, departure, yard }, region) => ({
      job: spec.id, objective: panel, origin, region, ...(departure && { departure }), ...(yard && { yard }),
    });
    f.settings.mission = { ...operation, transmit: true, ...task(sites.get(fort), "본거지"), second: task(sites.get(objective), "외곽") };
  } else if (operation) f.settings.mission = { ...operation, transmit: true, objective: relay };
  const branch = [...sites.values()].find(s => s.spec.site.branch);
  const panel = branch?.panel ?? sites.get(objective)?.panel ?? relay;
  const spawn = f.settings.spawn = Object.fromEntries(["x", "z"].map((k, i) => [k, Math.round(at(drop.cx, drop.cy)[i])]));
  if (job) spawn.dive = true;
  if (panel && map.planet === "temperate") addSkyline(f, spawn, panel);
  const exit = f.add("exit", ...at(extract.cx, extract.cy), { name: "귀환 지점", type: "free" }, "exit-1");
  // The faction's squads: its sites' and its patrols' (field-combat.js), its
  // Helldivers 2 patrols (patrolsHd2) at the map's difficulty on 1-10. No
  // site slots (`roles`: the top-down field's guard posts, site-guards.js), so
  // every unit here is its own profile and nothing of another's under it.
  const { enemyRules: { roles, ...enemyRules }, patrolWaves } = fieldCombat({ ...units,
    patrols: units.patrolsHd2 ?? units.patrols, reinforcement: units.reinforcementHd2 ?? units.reinforcement,
  }, map.difficulty, HD2_LEVELS), posts = [], facilities = [];
  for (const s of map.stamps) {
    if (s !== objective && s.role !== "outpost") continue;
    const kind = s === objective ? "objective" : s.site?.kind === "fort" ? "fort" : s.role, [x, z] = at(s.cx, s.cy);
    const site = sites.get(s);
    if (!s.roadside) f.add("landmark", x, z, { name: site?.spec.name ?? NAMES[kind] ?? s.label, siteKind: kind, type: site || s === objective ? "objective" : "landmark" });
    posts.push({ x, z });
    facilities.push({ kind, tier:map.stronghold ? s.tier : undefined, area: guardArea(x, z, Math.max(s.w, s.h) * STAMP_CELL / 2),
      deck:s.deck, court:s.grade && Math.min(s.w,s.h)-1,
      beats:s.beats?.map(([dx,dz])=>[x+(s.mirror?-dx:dx),z+dz]),
      armorLane: site?.armorLane, gates: s.gates.map(({ x, y, dx, dy }) => {
        const [gx, gz] = at(x, y);
        return { x: gx, z: gz, dx, dz: dy, roadside:s.roadside };
      }) });
  }
  Object.assign(f.settings, JSON.parse(JSON.stringify({ enemyRules, patrolWaves })), { greybox: false, faction });
  f.settings.patrolWaves.posts = posts;
  // Tab's map shows the whole world, the field game's only its 380 m.
  f.settings.minimap = { ...FIELD_RADAR, span: N };
  // Outside the generator's mission circle its countdown runs (rules/combat/
  // mission-area.js). The 380 mm penalty shell keeps its original blast.
  const { centre, missionRadiusM, desertion } = map.oob, [x, z] = at(...centre);
  f.settings.missionArea = { x, z, radius: missionRadiusM, seconds: desertion.countdownSec,
    blast: { radius: 3.5, damage: 250, innerRadius: 2.5, innerDamage: 600, falloff: false } };
  // Patrols start and go inside it too (rules/ai/patrol-waves.js `onGround`).
  f.settings.patrolWaves.ground = Array.from({ length: CIRCLE_CORNERS }, (_, i) => i / CIRCLE_CORNERS * Math.PI * 2)
    .map(turn => [x + Math.cos(turn) * missionRadiusM, z + Math.sin(turn) * missionRadiusM].map(v => Math.round(v * 10) / 10));
  f.settings.generator = { name: "Cheekdivers field v12", seed: map.seed, planet: map.planet, difficulty: map.difficulty, ms: Math.round(map.genMs), attempts: map.attempts, routeOk: map.routeOk };
  return { field: f, facilities, approach: map.nav.paths.DO.pts, starts: [[spawn.x, spawn.z]], goals: posts.map(p => [p.x, p.z]),
    exits: [[exit.x, exit.z]], panel, stations, branch, stores: map.stamps.flatMap(s => s.stores),
    access: [...sites.values()].flatMap(s => s.access) };
}

// A cargo gate belongs to the field, never to the truck. Start at the
// outer end of its prepared exit. Reject footpaths too narrow for the cab.
function cargoGate(job, escape, grid, doc, field) {
  const {W,open,cell}=grid, blocked=new Uint8Array(open.length);
  const area=doc.missionArea, exit=job.departure.at(-1);
  for(let k=0;k<open.length;k++) {
    if (!open[k] || !open[k-1] || !open[k+1] || !open[k-W] || !open[k+W] ||
        !open[k-W-1] || !open[k-W+1] || !open[k+W-1] || !open[k+W+1]) blocked[k]=1;
  }
  const dist=distances(grid,exit.x,exit.z,blocked);
  let best=Infinity;
  for(let i=0;i<72;i++) for (const delta of [0,12,-12,24,-24]) {
    const a=i*Math.PI/36, d=escape.distance+delta;
    const x=Math.round(job.origin.x+d*Math.sin(a)), z=Math.round(job.origin.z+d*Math.cos(a));
    const at={x,z}, steps=dist[cell(x,z)];
    if (!(steps>0) || groundDistance(area,at)>area.radius-22 ||
        groundDistance(job.branch,at)<32 || groundDistance(doc.spawn,at)<35 ||
        doc.patrolWaves.posts.some(post=>groundDistance(at,post)<45)) continue;
    const score=steps+Math.abs(delta)*1.4+15*(1-Math.cos(a));
    if (score>=best) continue;
    const y=field.h(x,z);
    let flat=true;
    for (let dx=-7;flat && dx<=7;dx++) for (let dz=-7;dz<=7;dz++) {
      if (blocked[cell(x+dx,z+dz)] || Math.abs(field.h(x+dx,z+dz)-y)>1.22) { flat=false; break; }
    }
    if (!flat) continue;
    best=score;
    job.warp={ x,z,angle:Math.atan2(exit.x-x,exit.z-z) };
  }
  // If the warp lies behind the gate, the direct bearing goes back
  // through the garrison. Find a wide cross lane beyond the boom using
  // the same buffered vehicle grid. Leave the rock field intact.
  if (!job.warp) return false;
  // Some exits also face a bank just beyond the apron, with the portal
  // well off to one side. Point into the cross lane before that bank.
  const back=job.warp.z<exit.z;
  let bend=back;
  for(let dz=7;dz<=24 && !bend;dz++) bend=!!blocked[cell(exit.x,exit.z+dz)];
  if (bend) {
    const side=Math.sign(job.warp.x-exit.x) || 1;
    const edge=job.origin.x+side*(job.yard.w/2+6);
    const reach=back ? Math.abs(edge-exit.x) : 18;
    let longest=14;
    for(const depth of [12,10,14,9,15,7,6,5]) {
      if (depth<9 && job.yard.turn) break;
      let run=0;
      const z=exit.z+depth;
      while(run<reach) {
        const k=cell(exit.x+side*run,z);
        if(blocked[k] || blocked[k+W] || blocked[k-W] || dist[k]<0) break;
        run++;
      }
      if(run<=longest) continue;
      longest=run;
      job.yard.turn={x:exit.x+side*(run-2)-job.origin.x,z:z-job.origin.z};
    }
  }
  return true;
}

// Put supply packs on each leg with a clear approach to either pack.
// Use the same floor as the squad and patrols. Prefer a short detour but
// keep some distance from the drop zone, main objective and return point.
function placeSupplies({ panel, exits, stations, branch, stores, field }, grid, { dist: fromDrop, fromEnd }, doc, supply) {
  const separation = branch?.spec.site.branch;
  if (!supply && !separation) return true;
  const opts = { diagonal: false }, goal = grid.cell(panel.x, panel.z), end = grid.cell(...exits[0]);
  const fromGoal = distances(grid, panel.x, panel.z, null, opts);
  const sites = [];
  for (const station of stations) {
    const d = station.w / 2 + 1.5;
    for (const [i, [dx, dz]] of [[0, 1], [1, 0], [0, -1], [-1, 0]].entries()) {
      const x = station.x + dx * d, z = station.z + dz * d, k = grid.cell(x, z);
      if (!clear(grid, x, z) || fromDrop[k] < 0 || fromGoal[k] < 0 || fromEnd[k] < 0) continue;
      if (![-1, 1].every(side => clear(grid, x - dz * side, z + dx * side) &&
          clear(grid, x + dx - dz * side, z + dz + dx * side))) continue;
      const crowd = Math.max(0, 64 - Math.min(fromGoal[k], fromDrop[k], fromEnd[k]));
      const angle = i * Math.PI / 2;
      const out = fromDrop[k] + fromGoal[k] - fromDrop[goal];
      const back = fromEnd[k] + fromGoal[k] - fromGoal[end];
      sites.push({ station, x, z, angle, out: out + crowd * 3, back: back + crowd * 3 });
    }
  }
  // Choose a reachable, separate worksite on the approach. Re-use the
  // supply walk test and reserve the whole building, not just its front cell.
  if (separation) {
    let best;
    for (const s of sites) {
      if (Math.hypot(s.x-panel.x,s.z-panel.z) < separation ||
          Math.hypot(s.x-doc.spawn.x,s.z-doc.spawn.z) < 55 ||
          Math.hypot(s.x-exits[0][0],s.z-exits[0][1]) < 55) continue;
      if (!best || s.out < best.out) best = s;
    }
    if (!best) return false;
    const { station, x, z, angle } = best;
    station.look = "substation";
    station.rotation = angle;
    const job = doc.mission.job === branch.spec.id ? doc.mission : doc.mission.second;
    job.branch = { x, z, angle };
    const escape=branch.spec.work.cargo?.escape;
    if (escape && !cargoGate(job,escape,grid,doc,field)) return false;
    for (let i = sites.length - 1; i >= 0; i--) if (sites[i].station === station) sites.splice(i, 1);
  }
  if (!supply) return true;
  for (const store of stores) {
    const [x, z] = at(...store), k = grid.cell(x, z);
    if (!clear(grid, x, z) || fromDrop[k] < 0 || fromEnd[k] < 0) return false;
    (doc.supplySites ??= []).push({ x, z, rotation: 0, kind: supply, ammoOnly: true });
  }
  for (const leg of ["out", "back"]) {
    if (!sites.length) break;
    sites.sort((a, b) => a[leg] - b[leg]);
    const { x, z, angle, station } = sites[0];
    // The aerial marks the packs from afar. Only square roofs rotate.
    station.look = "depot";
    station.rotation = angle;
    (doc.supplySites ??= []).push({ x, z, rotation: angle, kind: supply });
    for (let i = sites.length - 1; i >= 0; i--) if (sites[i].station === station) sites.splice(i, 1);
  }
  return true;
}

// Point down the first stretch of the approach, favouring a clear line
// out of the landing area. Use the same grid that accepts the field.
function openingYaw({ approach, field: { settings: { spawn } } }, grid) {
  const [x, z] = at(...approach[Math.min(22, approach.length - 1)]);
  const forward = Math.atan2(spawn.x - x, spawn.z - z);
  let best = -Infinity, yaw = forward;
  for (let offset = -5; offset <= 5; offset++) {
    const a = forward + offset * Math.PI / 15, dx = -Math.sin(a), dz = -Math.cos(a);
    let clear = 1;
    while (clear <= 18 && grid.open[grid.cell(spawn.x + dx * clear, spawn.z + dz * clear)]) clear += 0.5;
    const score = clear - Math.abs(offset) * 1.5;
    if (score > best) { best = score; yaw = a; }
  }
  return yaw;
}

// The seed's field; the next seed's where the game's walk grid does not reach
// every site and the extraction (as field-climate.js takes only reachable
// fields). The grid includes the final colliders, shore and centimetre
// rounding, so check it even when the earlier terrain routes succeeded.
export function hd2FieldDocument(seed = (Math.random() * 1e9) | 0, { id = "shoulder-random", faction = FIELD_FACTION, operation = mapFor(id).operation, job: choice, ...options } = {}) {
  const job = operation && FIELD_JOBS.find(j => j.id === choice);
  for (let i = 0; i < TRIES; i++) {
    const map = hd2Map(seed + i, { ...HD2_FIELD, ...options, preview: false, objectiveStamp: job && "compound" });
    if (!map.nav.paths.DO || (job && !map.plots?.fort)) continue;
    const made = fieldOf(map, { id, faction, operation, job });
    // Check the centimetre heights the raid receives, including slopes at
    // the limit. The document shares its entities and wave settings with f.
    const f = made.field, doc = f.document();
    f.heights.set(doc.terrain.heights.values);
    const grid = walkGrid(f), floor = patrolGround(made, grid);
    if (!floor || made.access?.some(([x, z]) => floor.dist[grid.cell(x, z)] < 0) ||
        !placeSquads(f, grid, made.facilities, map.difficulty)) continue;
    if (!placeSupplies(made, grid, floor, doc, mapFor(id).fieldSupply)) continue;
    doc.patrolWaves.walk = floor.walk;
    const quarters = doc.patrolWaves.barracks;
    if (quarters) quarters.houses = doc.entities.filter(e => e.breakable?.door).length;
    // A level camera sees the map from end to end: its fixed scenery and
    // ground are drawn in cells this wide (view/world/static-world.js
    // drawCell). In 32 m cells the view held 213 ground cells and 128 small
    // stone and trunk batches, most over 120 m off (2026-12-19). Wider ground
    // cells (150 m) drew 17 fewer but 700k more triangles: kept at 96.
    const cameraYaw = openingYaw(made, grid);
    return { ...doc, spawn: { ...doc.spawn, rotation: cameraYaw + Math.PI }, cameraYaw, drawCell: DRAW_CELL };
  }
  throw new Error(`hd2-field: no walkable map from seed ${seed} to ${seed + TRIES - 1}`);
}
