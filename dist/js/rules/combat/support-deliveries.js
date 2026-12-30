import { intersectVolumeSegmentT } from "../../engine/lib/geometry/volume-query.js";
import { trim } from "../../engine/lib/object-shape.js";
import { EffectPool } from "../../engine/lib/effect-pool.js";
import { shapeOverlaps } from "../../engine/areas.js";
import { contains } from "../../engine/lib/geometry/rotated-rect.js";
import { random as simulationRandom } from "../simulation/context.js";
import { GUN_SLOTS, SUPPORT_SLOT } from "../../content/inventory/items.js";
import { CALLS } from "../../content/calls.js";
import { SUPPORT_POD, REINFORCE_DROP, packReadyAt, dropHeight, diveHeight, diveOffset, breachHeight, breachSeconds } from "../../content/combat/support-pod.js";
import { InventoryGrid } from "../inventory/grid.js";
import { createItem } from "../inventory/items.js";
import { INTERACT_REACH, INTERACT_FLOOR_GAP } from "../inventory/containers.js";
import { weaponAmmo } from "./ammunition.js";
import { rulesOf } from "../../content/games/rules-of.js";
import { CASTS } from "./call-casts.js";

// Nearer than this (m), the thrower stood on it: no way to face.
const FACING_NEAR = .5;
// Spread retries around the ring instead of walking along a blocked edge.
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const NO_PACKS = Object.freeze([]);
const nextPack = (cargo) => cargo.packs.find((pack, i) => !pack.taken && cargo.stood >= packReadyAt(i));

// Same lateral offsets for testing a landing and dispatching it.
function podSpot(origin, yaw, side, out = {}) {
  out.x = origin.x + side * Math.cos(yaw);
  out.z = origin.z - side * Math.sin(yaw);
  out.yaw = yaw;
  return out;
}
export function deliverySlots(map, players) {
  const rules = rulesOf(map), calls = rules.calls ?? CALLS;
  const slots = [];
  for (const kind of rules.supportCalls ?? []) {
    const call = calls[kind];
    // A single-use call (uses) needs one cargo per use, a repeating one as many as can lie out at once.
    if (call?.packs === undefined) continue;
    // One pod in flight and one spent shell per rider, independent of tickets.
    const count = players * (call.reinforce ? 2 : call.uses ?? Math.ceil(call.lifetime / call.cooldown));
    for (let i = 0; i < count; i++) slots.push({ call, site: null });
  }
  // A fixed supply site owns only its packs. Its slot never enters the
  // queue of callable pods, even when both use the same restock recipe.
  for (const site of rules.supplySites ?? []) {
    const call = calls[site.kind];
    slots.push({ call: site.ammoOnly ? { ...call, packs: 1, restock: null } : call, site });
  }
  return slots;
}

// One pack feeds every equipped gun. A shared calibre draws from one bag reserve.
function restock(session, guns, call, loadout) {
  // With the map's own hands each gun has its own spare rounds (session.spares).
  const { bag } = session, amounts = new Map(), spares = new Map();
  for (const slot of GUN_SLOTS) {
    const weapon = session.equipment[slot], row = guns?.[weapon?.kind];
    if (!row) continue;
    if (loadout) {
      const spare = session.spares?.get(weapon.id) ?? row.packRounds;
      if (spare < row.maxReserve) spares.set(weapon.id, Math.min(row.maxReserve, spare + row.packRounds));
      continue;
    }
    const ammo = weaponAmmo(weapon);
    const count = Math.min(row.packRounds, row.maxReserve - bag.count(ammo));
    if (count > (amounts.get(ammo) ?? 0)) amounts.set(ammo, count);
  }
  // Each kind is filled to its max, or by add at most.
  for (const [row, { max, add = max }] of Object.entries(call.restock ?? {})) {
    const kind = row === "grenade" ? session.raid?.grenade ?? row : row;
    const count = Math.min(add, max - session.count(kind));
    if (count > 0) amounts.set(kind, count);
  }
  // A delivered weapon (call.give) comes with its field row's full reserve.
  const given = (call.give ?? []).map(kind => createItem(kind));
  for (const weapon of given) {
    const ammo = weaponAmmo(weapon), row = guns?.[weapon.kind];
    if (row && loadout) spares.set(weapon.id, row.maxReserve);
    else if (row) amounts.set(ammo, Math.max(amounts.get(ammo) ?? 0, row.maxReserve - bag.count(ammo)));
  }
  if (!amounts.size && !spares.size && !given.length) return false;
  const staged = new InventoryGrid(bag.width, bag.height, bag.entries.map(e => ({ ...e, item: { ...e.item } })));
  // It goes in the hands' support slot where the map has one, else in the bag.
  const hand = given.length > 0 && Boolean(loadout?.slots.includes(SUPPORT_SLOT));
  if (hand && session.equipment[SUPPORT_SLOT]) return false;
  for (const weapon of hand ? given.slice(1) : given) if (!staged.add(weapon)) return false;
  for (const [kind, count] of amounts) {
    for (let left = count; left > 0;) {
      const stack = createItem(kind, left);
      left -= stack.quantity;
      if (!staged.add(stack)) return false;
    }
  }
  // Preserve item and equipment references while committing the whole pickup.
  staged.entries.forEach((entry, i) => {
    if (i < bag.entries.length) bag.entries[i].item.quantity = entry.item.quantity;
    else bag.entries.push(entry);
  });
  for (const [id, rounds] of spares) (session.spares ??= new Map()).set(id, rounds);
  if (hand) session.equipment[SUPPORT_SLOT] = given[0];
  return true;
}

export class SupportDeliveries {
  constructor(map, world, players) {
    this.world = world;
    const rules = rulesOf(map);
    this.reinforceKind = rules.supportCalls?.find(k => CALLS[k]?.reinforce);
    this.reinforceDelay = rules.reinforceDelay ?? 0;
    this.deploying = !!(map.spawn?.dive && rules.calls?.[this.reinforceKind]?.reinforce.dive);
    this.spacing = rules.partySpacing ?? 2 * SUPPORT_POD.reach;
    this.mission = rules.missionArea && { shape: "round", ...rules.missionArea };
    this.reserves = (CALLS[this.reinforceKind]?.reinforce.perPlayer ?? 0) * players;
    this.refill = 0;
    this.waiting = [];
    this.guns = rules.weaponRules?.guns;
    this.loadout = rules.loadout;
    this.active = [];
    this.pool = new EffectPool(() => null, 0, { fixed: true });
    this.reach = { shape: "round", x: .5, z: .5, radius: .5, inclusive: false, minY: .5, maxY: .5, inclusiveHeight: true };
    this.stockMask = 0;
    deliverySlots(map, players).forEach(({ call, site }, slot) => {
      const cargo = { slot, call, pending: false, at: {}, impactAt: {}, yaw: 0, packs: Array.from({ length: call.packs }, (_, i) =>
        ({ id: `support-pack-${slot}-${i}`, name: call.label, delivery: true, taken: true })) };
      if (!site) { this.pool.release(cargo); return; }
      const front = { x: site.x + Math.sin(site.rotation), z: site.z + Math.cos(site.rotation) };
      const index = this.active.length;
      this.place(cargo, site, front, true);
      cargo.descent = 0;
      cargo.stood = packReadyAt(cargo.packs.length - 1) + 1;
      cargo.stock = 1 << index;
      this.stockMask |= cargo.stock;
    });
  }
  // The first deployment keeps the authored party spawns, kits and tickets.
  // It starts on the first playable tick so loading and co-op readiness don't
  // spend any of the descent. Later calls use the same flight and emergence.
  deploy(states) {
    this.deploying = false;
    for (const { combat, player, index } of states) {
      const support = combat.supportCalls, kind = this.reinforceKind, call = support.callFor(kind);
      const { x, z } = player.position;
      const cast = CASTS.delivery.start(support, kind, call, { x, z, yaw: player.yaw }, 0);
      if (!cast) continue;
      cast.cargo.owner = index;
      combat.dead = player.dead = true;
      combat.reinforcing = { cast: true, entry: true };
      combat.deathAge = this.reinforceDelay;
      player.snapshotVisible = false;
    }
  }
  // A random heading on the 30 m ring. Try the whole formation, including
  // its walk out of the doors, before accepting a direction. Only tighten
  // the ring on a confined field with no usable spot at that distance.
  autoDrop(count, rule) {
    const { player, ai } = this.waiting.at(-1);
    const turn = simulationRandom() * Math.PI * 2, exit = rule.threshold + rule.walk;
    const point = {}, near = { x: 0, z: 0, yaw: 0 };
    const clearanceSq = (rule.clearance + (count - 1) * this.spacing / 2) ** 2;
    for (let distance = rule.autoDistance; distance > 0; distance -= 5) {
      let fallback = null, bestSq = -1;
      const samples = Math.ceil(2 * Math.PI * distance); // one probe per metre of circumference at most
      for (let i = 0; i < samples; i++) {
        const a = turn + i * GOLDEN_ANGLE;
        near.x = player.position.x + Math.cos(a) * distance;
        near.z = player.position.z + Math.sin(a) * distance;
        // When surrounded, keep the widest gap. Skip terrain probes for
        // directions that cannot improve an already walkable landing.
        let gapSq = clearanceSq;
        for (const e of ai.enemies) {
          if (!e.alive) continue;
          const dx = e.position.x - near.x, dz = e.position.z - near.z;
          gapSq = Math.min(gapSq, dx * dx + dz * dz);
          if (gapSq <= bestSq) break;
        }
        if (gapSq <= bestSq) continue;
        // Turn the line as well, so four riders can fit along a narrow bank.
        near.yaw = (i % 8) * Math.PI / 4;
        let j = 0;
        for (; j < count; j++) {
          podSpot(near, near.yaw, (j - (count - 1) / 2) * this.spacing, point);
          if (this.mission && !shapeOverlaps(this.mission, point)) break;
          if (!this.world.canStand(point.x, point.z, SUPPORT_POD.reach) || ai.patrolWaves?.reachable(point) === false) break;
          point.x += Math.sin(near.yaw) * exit;
          point.z += Math.cos(near.yaw) * exit;
          if ((this.mission && !shapeOverlaps(this.mission, point)) || !this.world.canStand(point.x, point.z, .5)) break;
        }
        if (j < count) continue;
        if (gapSq >= clearanceSq) return near;
        bestSq = gapSq;
        fallback = { ...near };
      }
      if (fallback) return fallback;
    }
    return ai.map.spawn;
  }
  // Every beacon and an automatic squad drop consume the same queue.
  // Assign the cast to the rider so the ordinary pod boards the right player.
  reinforce(at, from) {
    const count = Math.min(this.waiting.length, this.reserves);
    if (!count) return false;
    const kind = this.reinforceKind, call = this.waiting[0].supportCalls.callFor(kind);
    const origin = at ?? this.autoDrop(count, call.reinforce);
    const dx = from ? from.x - origin.x : 0, dz = from ? from.z - origin.z : 0;
    const yaw = from ? Math.atan2(dx, dz) : origin.yaw ?? 0;
    let firstHit = false;
    for (let i = 0; i < count; i++) {
      const combat = this.waiting[0];
      const side = (i - (count - 1) / 2) * this.spacing;
      const spot = podSpot(origin, yaw, side);
      const cast = CASTS.delivery.start(combat.supportCalls, kind, call, spot, 0, from);
      if (!cast) break;
      // Reserve the spot and ticket now. A beacon can arrive partway
      // through a rider's fall, or long after it finished.
      const wait = Math.max(0, this.reinforceDelay - (combat.deathAge ?? 0));
      if (wait > 0) { cast.age = -wait; cast.cargo.pending = true; }
      if (!firstHit) firstHit = call.castSeconds + wait;
      cast.cargo.owner = combat.input.player;
      this.waiting.shift();
      combat.reinforcing.cast = true;
      this.reserves--;
      if (!this.reserves) this.refill = call.reinforce.refill;
    }
    return firstHit;
  }
  // from: where its beacon was thrown from; the pod's front (its doors, +z
  // turned by `yaw`) faces it (user 2026-12-18). Without a thrower, keep
  // the tested automatic formation's heading or face +z.
  dispatch(call, at, from = null) {
    let cargo = this.pool.takeMatching(slot => slot.call === call);
    if (!cargo && call.reinforce) {
      const empty = this.active.findIndex(p => p.call === call && !p.descent && !p.rider);
      if (empty >= 0) cargo = this.active.splice(empty, 1)[0];
    }
    return cargo ? this.place(cargo, at, from) : null;
  }
  place(cargo, at, from, stationary = false) {
    // Plan the line through the shell before descent. A surviving vehicle
    // inside the bay must deflect both the visible pod and its debris body.
    cargo.roof=!stationary && cargo.call.impact?.vertical && this.world.records.find(r =>
      !r.disabled && r.breakable?.collapse==="building" && cargo.call.impact.damage>=r.hp &&
      contains(r,at.x,at.z,.01));
    cargo.breach = !!cargo.roof;
    const pos = this.world.findStandable(at.x,at.z,.5,undefined,undefined,cargo.roof || null);
    if (cargo.breach && !contains(cargo.roof,pos.x,pos.z,.01))
      Object.assign(cargo.at,{x:at.x,z:at.z,y:this.world.floorHeightAt(at.x,at.z)});
    else Object.assign(cargo.at,pos);
    const dx = from ? from.x - pos.x : 0, dz = from ? from.z - pos.z : 0;
    cargo.yaw = dx * dx + dz * dz > FACING_NEAR * FACING_NEAR ? Math.atan2(dx, dz) : at.yaw ?? 0;
    const acrossX = Math.cos(cargo.yaw), acrossZ = -Math.sin(cargo.yaw);
    cargo.stock = 0;
    cargo.descent = 1;
    cargo.left = Infinity;
    cargo.stood = 0;
    cargo.rider = null;
    cargo.owner = null;
    this.spreadPacks(cargo,at.ammoOnly,acrossX,acrossZ);
    this.active.push(cargo);
    return cargo;
  }
  spreadPacks(cargo,ammoOnly,acrossX,acrossZ) {
    const pos=cargo.at;
    // Packs in a row 1.6 m apart across the pod; a lone pack lies beside it.
    const n = cargo.packs.length;
    cargo.packs.forEach((pack, i) => {
      const side = n > 1 ? (2 * i + 1 - n) * SUPPORT_POD.reach : ammoOnly ? 0 : 1;
      const x=pos.x+acrossX*side, z=pos.z+acrossZ*side;
      Object.assign(pack, cargo.breach ? {x,z,y:this.world.floorHeightAt(x,z)} : this.world.findStandable(x,z,.25));
      pack.taken = false;
    });
  }
  hitRoof(cast, combat) {
    const { cargo, age }=cast, { roof, at, call, descent }=cargo;
    let rise=cast.endAt===undefined ? roof.maxY-at.y : cargo.impactAt.drop;
    if (cast.endAt===undefined) {
      if (roof.disabled) return;
      const dive=call.reinforce?.dive, remaining=descent * call.castSeconds;
      const height=dive ? diveHeight(remaining,call.castSeconds)
        : dropHeight(descent,call.reinforce ? REINFORCE_DROP.extraHeight : 0);
      if (height>rise+.001) return;
      // Test the rider on the incoming arc. The foot can pass an eave
      // and only cross into the footprint several metres below the roof.
      const along=dive ? diveOffset(remaining,height) : 0;
      const x=at.x+Math.sin(cargo.yaw)*along, z=at.z+Math.cos(cargo.yaw)*along;
      if (dive && !contains(roof,x,z,.01)) return;
      if (roof.triangles) {
        const top=roof.maxY+1, bottom=roof.minY-1;
        const t=intersectVolumeSegmentT(roof,{x,y:top,z},{x,y:bottom,z},0);
        if (t==null) return;
        rise=top-t*(top-bottom)-at.y;
        if (height>rise+.001) return;
      }
      const y=at.y+(dive ? Math.min(rise,height) : rise);
      Object.assign(cargo.impactAt,{x,y,z,drop:call.reinforce ? 0 : rise});
      if (!combat.cover.damage(roof, call.impact.damage, "blast", call.impact, cargo.impactAt)) return;
      if (call.reinforce) return; // the rider keeps the shared dive clock
      cast.contactAt=age;
      cast.endAt=age+breachSeconds(rise);
    }
    // Losing speed to the roof, the foot sinks into a torn panel, then
    // accelerates into the room. Invert the same arc used by the pod view.
    const height=breachHeight(rise,age-cast.contactAt);
    cargo.descent=1-Math.sqrt(Math.max(0,1-height/dropHeight(1)));
  }
  land(cargo, combat) {
    cargo.left = cargo.call.lifetime;
    // The cast belongs to the rider, even when someone else threw the beacon.
    cargo.rider = cargo.call.reinforce ? combat : null;
    const { x, y, z } = cargo.at;
    Object.assign(cargo.impactAt, { x, y: y + 1, z, drop:0 });
    if (cargo.call.impact) combat.grenades.explode(cargo.impactAt, cargo.call.impact);
    if (cargo.breach) {
      cargo.breach=false;
      cargo.roof=null;
      Object.assign(cargo.at,this.world.findStandable(x,z,.5));
      this.spreadPacks(cargo,false,Math.cos(cargo.yaw),-Math.sin(cargo.yaw));
    }
    cargo.rider?.boardPod(cargo.at, cargo.call.reinforce, cargo.yaw);
  }
  update(dt) {
    if (this.refill > 0) {
      this.refill = Math.max(0, this.refill - dt);
      if (!this.refill) this.reserves = 1;
    }
    for (let i = this.active.length - 1; i >= 0; i--) {
      const cargo = this.active[i];
      if (cargo.stock) continue;
      cargo.left -= dt;
      // Seconds standing since it landed (the pod's doors open by it).
      if (!cargo.descent) cargo.stood += dt;
      const rule = cargo.call.reinforce;
      if (cargo.rider && cargo.stood >= rule.emergeAt) { cargo.rider.reinforced(cargo.at, rule, cargo.yaw); cargo.rider = null; }
      // An empty equipment pod gets a short last expression before collection.
      if (cargo.left > 0) continue;
      this.active.splice(i, 1);
      this.pool.release(cargo);
    }
  }
  // Loose packs can be taken in either order as soon as they land.
  // A pod keeps its own interaction radius and drawer release order.
  nearby(position) {
    const { x, y, z } = position, reach = this.reach;
    reach.x = x; reach.z = z;
    reach.minY = y - INTERACT_FLOOR_GAP; reach.maxY = y + INTERACT_FLOOR_GAP;
    let nearest = null, distance = Infinity;
    for (const cargo of this.active) {
      if (cargo.descent > 0 || cargo.left <= 0 || (cargo.stock && !(this.stockMask & cargo.stock))) continue;
      const loose = cargo.stock;
      reach.radius = INTERACT_REACH + (loose ? 0 : SUPPORT_POD.reach);
      for (let i = 0; i < cargo.packs.length; i++) {
        const pack = cargo.packs[i];
        if (pack.taken || (!loose && cargo.stood < packReadyAt(i))) continue;
        const at = loose ? pack : cargo.at;
        if (Math.abs(x - at.x) > reach.radius || Math.abs(z - at.z) > reach.radius || !shapeOverlaps(reach, at)) continue;
        const d = Math.hypot(x - at.x, z - at.z);
        if (d < distance) { nearest = pack; distance = d; }
        if (!loose) break;
      }
    }
    return nearest ? [{ ...nearest, distance }] : NO_PACKS;
  }
  collect(id, position, session) {
    if (this.nearby(position)[0]?.id !== id) return false;
    for (const cargo of this.active) {
      const pack = cargo.packs.find(p => p.id === id);
      if (!pack) continue;
      if (!restock(session, this.guns, cargo.call, this.loadout)) return false;
      pack.taken = true;
      if (!cargo.stock && cargo.packs.every(p => p.taken)) cargo.left = Math.min(cargo.left, SUPPORT_POD.emptyHold);
      if (cargo.stock && !nextPack(cargo)) this.stockMask &= ~cargo.stock;
      session.changed();
      return true;
    }
    return false;
  }
  snapshot(out, playerIndex) {
    let count = 0;
    for (let i = 0; i < this.active.length; i++) {
      const cargo = this.active[i];
      if (cargo.pending) continue;
      const value = out[count++] ||= { at: {}, packs: [] };
      value.slot = cargo.slot;
      value.mine = cargo.owner === playerIndex;
      value.owner = cargo.owner;
      value.descent = cargo.descent;
      value.stood = cargo.stood;
      value.stock = cargo.stock;
      value.yaw = cargo.yaw;
      Object.assign(value.at, cargo.at);
      cargo.packs.forEach((pack, j) => Object.assign(value.packs[j] ||= {}, pack));
      value.packs.length = cargo.packs.length;
    }
    trim(out, count);
  }
}
