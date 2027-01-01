import { CALLS } from "../../content/calls.js";
import { contentText } from "../../content/pack.js";
import { combatEvent, combatId } from "../simulation/combat-events.js";
import { COVER_HP } from "./cover.js";
import { shapeOverlaps } from "../../engine/areas.js";
import { rulesOf } from "../../content/games/rules-of.js";
import { VEHICLES } from "../../content/world/vehicles.js";
import { vehicleRecord, vehicleCollider, resetVehicle } from "../game/vehicle-drive.js";
import { readySentry } from "./support-sentries.js";

export function* supportCoverSpecs(map) {
  for (const kind of rulesOf(map).supportCalls ?? []) {
    const spec = CALLS[kind]?.cover;
    if (spec) for (let i = 0; i < spec.capacity; i++) yield [kind, spec];
  }
}

// Reserve dynamic records before CoverSystem and the grenade physics world
// read them. Serialized raids keep their original dynamic record indices.
export function reserveSupportCover(map, world) {
  if (world.dynamic.some(r => r.deployCall)) return;
  for (const [kind, { size, breakable, look, cameraPass }] of supportCoverSpecs(map)) {
    world.dynamic.push({ ...size, x: 0, z: 0, minY: 0, maxY: size.height, angle: 0,
      kind: breakable ? "furniture" : "cover", deployCall: kind, cameraPass, deployedAt: 0, disabled: true,
      ...(breakable && { breakable, deployLook: look, aimYaw: 0 }), hp: breakable?.hp ?? COVER_HP });
  }
}

export function placeSupportCover(support, kind, at, floor) {
  const { combat } = support, { world } = combat.ai, spec = CALLS[kind].cover;
  let slot;
  for (const r of world.dynamic) {
    if (r.deployCall !== kind) continue;
    if (r.disabled) { slot = r; break; }
    if (!spec.sentry && (!slot || r.deployedAt < slot.deployedAt)) slot = r;
  }
  if (!slot || (spec.sentry && !canDeploy(combat, slot, at, floor))) {
    combat.toast?.(contentText(slot ? "support.noSpace" : "support.full", { name: CALLS[kind].label }));
    return false;
  }
  // Occupied slots are ordered across players in the shared world.
  slot.deployedAt = ++world.staticRevision;
  slot.x = at.x;
  slot.z = at.z;
  slot.minY = floor;
  slot.maxY = floor + slot.height;
  slot.hp = spec.breakable?.hp ?? COVER_HP;
  slot.disabled = false;
  if (spec.sentry) readySentry(slot, spec.sentry, combat.player, combat.player.yaw ?? 0);
  combatEvent(combat, "cover.place", combatId(combat, slot), slot.x, slot.minY, slot.z);
  return true;
}

// Room at the beacon for a thing w by d, height tall, at any heading: ground
// it can stand on (not too steep) and nothing solid (walls, buildings, rocks).
const roomFor = (world, { w, d, height }, { x, z }) => world.canStand(x, z, Math.sqrt(w * w + d * d) / 2, height);

// Ground a vehicle can sit on at the beacon, at any heading (a character's
// canStand let only a step's rise across its 5.6 m, so a called truck was
// refused on any slope: user 2026-12-19): its middle and SIT.points round it
// at half its diagonal on walkable floor (not water), their plane no steeper
// than spec.sit.slope degrees and none of them more than sit.bumps m off it,
// and nothing solid (walls, rocks) in its body over that ground. The plane's
// up (unit) it lands square to, or null.
const SIT = { slope: 28, bumps: 0.35, points: 12, floor: 0.3 }; // trial
export function vehicleSeat(world, spec, { x, z }) {
  const sit = { ...SIT, ...spec.sit }, r = Math.hypot(spec.w, spec.d) / 2;
  let sy = 0, sxy = 0, szy = 0, sxx = 0, lo = Infinity, hi = -Infinity;
  const ys = [];
  for (let i = 0; i <= sit.points; i++) {
    const a = i / sit.points * 2 * Math.PI, dx = i ? Math.sin(a) * r : 0, dz = i ? Math.cos(a) * r : 0;
    const floor = world.movementFloor(x + dx, z + dz);
    if (!floor.walkable) return null;
    ys.push([dx, dz, floor.y]);
    sy += floor.y; sxy += dx * floor.y; szy += dz * floor.y; sxx += dx * dx;
    lo = Math.min(lo, floor.y); hi = Math.max(hi, floor.y);
  }
  // Points evenly round the middle: the plane's rise along x and z apart.
  const mean = sy / ys.length, bx = sxy / sxx, bz = szy / sxx;
  if (Math.atan(Math.hypot(bx, bz)) * 180 / Math.PI > sit.slope) return null;
  if (ys.some(([dx, dz, y]) => Math.abs(mean + bx * dx + bz * dz - y) > sit.bumps)) return null;
  const hits = world.physics?.overlapUpright("move", x, z, r, lo + sit.floor, hi + spec.height);
  if (hits ? hits.length : !roomFor(world, { w: spec.w, d: spec.d, height: spec.height - sit.floor }, { x, z })) return null;
  const n = Math.hypot(bx, 1, bz);
  return { x: -bx / n, y: 1 / n, z: -bz / n };
}

function canDeploy({ ai, player }, { w, d, height }, { x, z }, floor) {
  if (!roomFor(ai.world, { w, d, height }, { x, z })) return false;
  const footprint = { shape: "box", x, z, w, d, minY: floor, maxY: floor + height };
  return !(ai.players ?? [player]).some(actor => !actor.dead && !actor.extracted && shapeOverlaps(footprint, actor)) &&
    !ai.enemies.some(actor => actor.alive && shapeOverlaps(footprint, actor));
}

// A vehicle a call brings (run.vehicle: the armed truck, flown in by
// flyover-cast.js), held as the cover slots are: each such call among a map's
// support calls has one vehicle of its own (record.deployCall), held from
// the load (no vehicle is made in a raid): stowed (no body, not drawn, nobody
// gets in) until its first call, then carried (still no body) until it lands
// on the beacon, from then a vehicle like any other. Called again it is
// taken from wherever it stands, whole again.
export const STOWED_AT = -50; // m: where a stowed one waits, under the ground

// [call kind, vehicle spec] for each call of the map's that brings one.
export function* callVehicleSpecs(map) {
  for (const kind of rulesOf(map).supportCalls ?? []) {
    const key = CALLS[kind]?.run?.vehicle;
    if (key) yield [kind, VEHICLES[key]];
  }
}
// A vehicle record held for a call: stowed.
export function stowVehicle(v, kind) {
  v.deployCall = kind;
  v.stowed = true;
  v.carried = false;
  v.collider.impactSpeed = 0;
  v.collider.disabled = true;
  return v;
}
// Hold one vehicle for each such call (the view places their models first:
// view/world/map-factories.js; a world without them gets bare records).
export function reserveCallVehicles(map, world) {
  world.vehicles ||= [];
  for (const [kind, spec] of callVehicleSpecs(map)) {
    if (world.vehicles.some(v => v.deployCall === kind)) continue;
    const v = vehicleRecord(spec, 0, STOWED_AT, 0, 0);
    v.collider = vehicleCollider(v);
    world.dynamic.push(stowVehicle(v, kind).collider);
    world.vehicles.push(v);
  }
}
// The call's vehicle, taken up to be carried to at, made whole (as a new one,
// where it is); null while someone is in it or it is on its way already, or
// if it has no room at the beacon (as a sentry: canDeploy; what stands there
// is crushed, so actors do not block it).
export function takeCallVehicle(combat, kind, at) {
  const v = (combat.ai.world.vehicles ?? []).find(r => r.deployCall === kind);
  if (!v) return null;
  if (v.occupied || v.boardingPlayer || v.carried) {
    combat.toast?.(contentText(v.carried ? "support.inTransit" : "support.inUse", { name: CALLS[kind].label }));
    return null;
  }
  const up = vehicleSeat(combat.ai.world, v.spec, at);
  if (!up) {
    combat.toast?.(contentText("support.noSpace", { name: CALLS[kind].label }));
    return null;
  }
  resetVehicle(v);
  v.stowed = false;
  v.carried = true;
  v.collider.disabled = true;
  v.collider.up = v.spec.walker ? null : up; // Only a chassis tilts to the landing plane.
  if (v.spec.sentry) readySentry(v, v.spec.sentry, null);
  return v;
}
