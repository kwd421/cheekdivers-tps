import { combatEvent, combatId, wreckEvent } from "../simulation/combat-events.js";
import { intersectVolumeSegmentT } from "../../engine/lib/geometry/volume-query.js";
import { contains, localPoint } from "../../engine/lib/geometry/rotated-rect.js";
import { barracks } from "../ai/barracks.js";
import { BALL, GRAVITY, blastDamage, blastPressure } from "../simulation/grenade-rules.js";

// Cover, as in Escape from Duckov (user, 2026-11-02). Within COVER_NEAR of a
// sandbag wall (collider kind "cover") the player is behind it: the wall rims
// white, every enemy shot from its far side (the half-space beyond the wall)
// stops in it, and the player's own shots pass it wherever they aim. Farther
// away, the wall stops the player's shots too, as a full-height column,
// unless the crosshair sat on an enemy when the shot was fired.
// A stopped shot damages the wall, which falls at 0 HP.
// In a game of exact bullets (ballistics.js) a sandbag wall is the solid it is
// for both sides' shots: over it they pass, into it they stop, and nobody
// behind it is shielded. Who sees over one shoots over it (firing-line.js).
export const COVER_HP = 200; // design 2026-10-25
export const COVER_NEAR = 1;
// Enemy fire (design 2026-10-26): sandbags within this far (m) of the
// shooter are shot over; farther ones stop the shot at any height.
export const COVER_SHOOT_OVER = 4;

// Use the contact with the other body's face, before the solver bounces
// the ball away. The end bay is the door, the opposite wall stays sealed.
const local = {};
function openPane(r, p) {
  const bay = r.breakable?.opening;
  if (!bay || p.y < r.minY + bay.sill || p.y > r.minY + bay.top) return false;
  const at = localPoint(r,p.x,p.z,local);
  const x = at.x - bay.left, u = x % bay.pitch;
  if (Math.abs(at.z - r.d/2) > BALL.radius*2 || x < 0 || x >= bay.count*bay.pitch) return false;
  return u > .51 && u < bay.pitch-.14 && Math.abs(u-bay.pitch/2-.702) > .08;
}

// A breakable keeps its damage policy on the map record. Only barracks
// need a periodic update. Fences and buildings react to impacts.
export class CoverSystem {
  constructor(world, view, combat) {
    this.world = world;
    this.combat = combat;
    this.records = world.records.filter((r) => r.kind === "cover");
    for (const r of world.dynamic ?? []) if (r.kind === "cover") this.records.push(r);
    this.breakables = world.records.filter((r) => r.breakable);
    for (const r of world.dynamic ?? []) if (r.breakable) this.breakables.push(r);
    this.view = view;
    for (const r of this.records) r.hp = COVER_HP;
    for (const r of this.breakables) r.hp = r.breakable.hp;
    this.deploy=barracks(combat,this.breakables);
    view?.bind(this.records, this.breakables);
  }
  // The nearest standing breakable a melee strike from p (facing yaw) reaches.
  meleeTarget(p, yaw, reach) {
    let best = null, bestGap = reach;
    for (const r of this.breakables) {
      if (r.breakable.collapse) continue;
      const gap = this.gap(r, p), dx = r.x - p.x, dz = r.z - p.z;
      const facing = Math.hypot(dx, dz) < 0.01 || Math.sin(yaw) * dx + Math.cos(yaw) * dz > 0;
      if (!r.disabled && facing && gap <= bestGap) { best = r; bestGap = gap; }
    }
    return best;
  }
  update(dt) { this.deploy?.(dt); }
  // A point in the record's frame: u along its width, v across its depth.
  local(r, p) {
    const dx = p.x - r.x, dz = p.z - r.z, c = Math.cos(r.angle ?? r.rotation ?? 0), s = Math.sin(r.angle ?? r.rotation ?? 0);
    return { u: c * dx - s * dz, v: s * dx + c * dz };
  }
  // Distance from a point to the record's footprint (0 inside it).
  gap(r, p) {
    const a = this.local(r, p);
    return Math.hypot(Math.max(0, Math.abs(a.u) - r.w / 2), Math.max(0, Math.abs(a.v) - r.d / 2));
  }
  markNear(combat) {
    // The wall is shared, its proximity outline belongs to this player.
    const marked = combat.nearCover ??= new Set();
    for (const r of this.records) {
      const near = !r.disabled && this.gap(r, combat.player.position) <= COVER_NEAR;
      if (marked.has(r) === near) continue;
      if (near) marked.add(r);
      else marked.delete(r);
      combatEvent(combat, "cover.mark", combatId(this.combat, r), near);
    }
  }
  // The cover that stops a shot from `from` at the player standing at `at`.
  protects(at, from) {
    for (const r of this.records) {
      if (r.disabled || this.gap(r, at) > COVER_NEAR) continue;
      const a = this.local(r, at), o = this.local(r, from);
      if (Math.sign(o.v) !== Math.sign(a.v)) return r;
    }
    return null;
  }
  // Distance along a ray to the nearest standing cover (aiming at it).
  rayHit(origin, direction, maxDistance = 200) {
    const to = { x: origin.x + direction.x * maxDistance, y: origin.y + direction.y * maxDistance,
      z: origin.z + direction.z * maxDistance };
    let nearest = null;
    for (const r of this.records) {
      if (r.disabled) continue;
      const t = intersectVolumeSegmentT(r, origin, to, 0);
      if (t !== null && (nearest === null || t < nearest)) nearest = t;
    }
    return nearest === null ? null : nearest * maxDistance;
  }
  // The cover stopping an enemy shot on from -> to (fired from origin): the
  // nearest standing cover farther than COVER_SHOOT_OVER from the origin,
  // as a full-height column. { t (0..1 along from -> to), record } or null.
  enemyShotBlock(origin, from, to) {
    return this.columnBlock(from, to, (r, x, z) =>
      Math.hypot(x - origin.x, z - origin.z) > COVER_SHOOT_OVER);
  }
  // The same for a player shot fired standing at `at`: covers within
  // COVER_NEAR of it are shot over.
  playerShotBlock(at, from, to) {
    return this.columnBlock(from, to, (r) => this.gap(r, at) > COVER_NEAR);
  }
  columnBlock(from, to, stops) {
    let nearest = null;
    for (const r of this.records) {
      if (r.disabled) continue;
      const t = intersectVolumeSegmentT({ ...r, minY: -Infinity, maxY: Infinity }, from, to, 0);
      if (t === null || (nearest && t >= nearest.t)) continue;
      const x = from.x + (to.x - from.x) * t, z = from.z + (to.z - from.z) * t;
      if (stops(r, x, z)) nearest = { t, record: r };
    }
    return nearest;
  }
  // Remove the ball from the solid's bounce solver once it clears the
  // sash. Keep the contact so it can drop behind the sill over time.
  catchGrenade(g, delay) {
    const p=g.surface, r=p.record;
    if (r.disabled || !openPane(r,p)) { p.record=null; return false; }
    const bay=r.breakable.opening, angle=r.angle ?? r.rotation ?? 0;
    const s=Math.sin(angle), c=Math.cos(angle);
    g.current.set(p.x-s*BALL.radius,p.y,p.z-c*BALL.radius);
    const end=g.landing;
    end.x=p.x-s*bay.depth;
    end.y=r.minY+bay.sill;
    end.z=p.z-c*bay.depth;
    p.travel=BALL.radius/bay.depth;
    p.speed=0;
    if (!g.landed && delay !== undefined) g.fuse=g.fuseTotal=delay;
    g.landed=end;
    return true;
  }
  settleGrenade(g,dt) {
    const p=g.surface, end=g.landing, point=g.current;
    p.travel=Math.min(1,p.travel+dt*7);
    point.x=p.x+(end.x-p.x)*p.travel;
    point.z=p.z+(end.z-p.z)*p.travel;
    // If another diver breaches it first, the ledge goes too.
    const floor=p.record.disabled ? p.record.minY+BALL.radius : end.y;
    p.speed+=GRAVITY*dt;
    point.y=Math.max(floor,point.y-p.speed*dt);
    if (point.y===floor) p.speed=0;
  }
  // Only fittings with a shear limit can fail in the pressure-only fringe.
  blast(r, center, shell, distance, reach) {
    const { collapse, shear } = r.breakable ?? {};
    const pressure = collapse ? blastPressure(distance, shell, this.combat.damage.staggerRule?.blast, reach) : 0;
    const damage = shear && pressure >= shear ? r.hp : distance < shell.radius ? blastDamage(distance, shell) : 0;
    return this.damage(r, damage, "blast", shell, center, collapse === "building" ? pressure : undefined);
  }
  // Returns true when this damage brought the cover down.
  damage(r, amount, how = "shot", shell, from, impactSpeed) {
    if (r.disabled || r.hp <= 0 || r.invulnerabilityLeft > 1e-8 || !(amount > 0)) return false;
    const by = r.breakable?.by;
    if (by && !(Array.isArray(by) ? by.includes(how) : by === how)) return false;
    if (how === "blast" && from && r.breakable?.opening) {
      const inside=from.y > r.minY && from.y < r.maxY && contains(r,from.x,from.z,-BALL.radius);
      if (inside || openPane(r,from) || (shell?.vertical && contains(r,from.x,from.z,.01))) amount=r.hp;
      else if (shell?.vertical) return false;
      // External pressure is shared by the wall and the occupied bay.
      else amount*=r.breakable.hp/(r.breakable.hp+COVER_HP);
    }
    r.hp -= amount;
    if (r.hp > 0) return false;
    // One authoritative contact. Debris transforms stay client-side.
    const hit = from && r.breakable?.collapse && this.local(r, from);
    const impact = hit && r.breakable.collapse === "building" ?
      { u:hit.u, v:hit.v, height:from.y-r.minY, pressure:impactSpeed ?? 0, vertical:!!shell?.vertical } : impactSpeed;
    if (impact?.vertical && from.drop) impact.drop=from.drop;
    this.disable(r, hit ? (hit.v > 0 ? -1 : 1) : undefined, false, impact);
    if (r.breakable) {
      if (r.breakable.cue) this.combat?.ai?.audio?.cue?.(r.breakable.cue, { at: { x:r.x, y:r.minY + 1, z:r.z } });
      // An expired or empty sentry goes straight to disable(), silently.
      if (r.breakable.wreck?.blast && this.combat) {
        const y=(r.minY+r.maxY)/2;
        wreckEvent(this.combat, {x:r.x,y,z:r.z},r.minY,r.breakable.wreck,shell);
      }
    }
    return true;
  }
  disable(r, side, spent = false, impact) {
    r.disabled = true;
    // Cached projectile traces re-read the static world.
    this.world.staticRevision++;
    combatEvent(this.combat, "cover.hide", combatId(this.combat, r), side, spent, impact);
  }
}
