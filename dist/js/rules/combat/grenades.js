import { trim } from "../../engine/lib/object-shape.js";
import { random as simulationRandom } from "../simulation/context.js";
import { EffectPool } from "../../engine/lib/effect-pool.js";
import { combatEvent, combatId } from "../simulation/combat-events.js";
import { playerSound, soundBlast } from "../simulation/audio-events.js";
import { Vec3 } from "../../engine/lib/math/vec3.js";
import { smooth } from "../../engine/lib/math/scalar.js";
import { aimBeamRay } from "../simulation/aim-beam.js";
import { groundDistance, shapeOverlaps, sphereDistance } from "../../engine/areas.js";
import { closestBodyPoint } from "../../engine/collision.js";
import { intersectPose } from "../../engine/body-shapes.js";
import { attachBeacon, ballisticsOf, beaconPoint, bulletBody } from "./ballistics.js";
import { ITEMS } from "../../content/inventory/items.js";
import { CALLS, callThrowable } from "../../content/calls.js";
import { FireFields } from "./fire.js";
import { FIRE } from "../../content/simulation/burn.js";
import { enemyThrowableSlots } from "../ai/patrol-waves.js";
import { GRENADE, BALL, SHELL, throwOrigin, throwReach, throwVelocity, viewThrowVelocity, lobVelocity, blastDamage, blastPushScale, shockwaveRadius, aboveFloor, rollLanding, rollLeft, rollVelocity, rollSpin, surfaceRoll, throwSpin, BEACON_STILL, beaconDelay } from "../simulation/grenade-rules.js";
import { shockwaveStep } from "./hit-stagger.js";
import { sentryShellSlots } from "./support-sentries.js";
import { rulesOf } from "../../content/games/rules-of.js";
import { FALL_PUSH } from "../../content/combat/fall-push.js";
import { blastVehicle } from "../game/vehicle-body.js";

// G draws one owned throwable at random.
export const GRENADE_KINDS = Object.keys(ITEMS).filter((kind) => ITEMS[kind].throwable);
// Holding a call's beacon spends no item.
export const throwableOf = (kind) => ITEMS[kind]?.throwable || callThrowable(kind);

const spends = (from) => from !== "trial" && from !== "call";
// Ground radius each effect marks (aim preview and live warning).
const FIRE_RADIUS = GRENADE.radius * FIRE.reach;
const THROW_CLIP = Object.freeze({ windupAt: 0.5, windupSeconds: 0.25, end: 1.36, releaseSpeed: 1.6 });
export const THROW_TWIST_SECONDS = 0.2;
const BALL_CAPACITY = Math.ceil(GRENADE.fuse / GRENADE.cooldown) + 1 + Object.keys(CALLS).length;
const AXES = ["x", "y", "z"];
const CHEST_HEIGHT = 1, EMPTY_OPTIONS = {};
const DOWN = new Vec3(0, -1, 0);
const makeThrowable = () => ({
  // from: where it was thrown (the thrower's hand at the throw).
  previous: new Vec3(), current: new Vec3(), drawn: new Vec3(), from: new Vec3(),
  landing: {}, landed: null, id: 0, handle: null, anchor: null, surface: { record: null },
  rotation: { x: 0, y: 0, z: 0, w: 1 },
});

export class Grenades {
  constructor(combat, view) {
    this.combat = combat;
    this.view = view;
    const world = combat.ai.world;
    this.floorHeight = world.floorHeightAt ? (x, z) => world.floorHeightAt(x, z) : (x, z) => world.floorAt(x, z).y;
    this.live = [];
    this.fallBlasts = [];
    this.fallBlastAt = new Vec3();
    const { map } = combat.ai;
    this.ballistics = ballisticsOf(map);
    this.frag = rulesOf(map).grenadeRules ? { ...GRENADE, ...rulesOf(map).grenadeRules } : GRENADE;
    const capacity = BALL_CAPACITY + enemyThrowableSlots(rulesOf(map).patrolWaves);
    const arcCapacity = sentryShellSlots(map);
    this.records = new EffectPool(makeThrowable, capacity + arcCapacity, { fixed: true });
    this.planData = { origin: new Vec3(), velocity: new Vec3(), time: 0 };
    this.aimTarget = new Vec3();
    this.reach = {};
    this.at = new Vec3();
    this.impactAt = new Vec3();
    this.blastArea = { shape: "sphere", margin: 0 };
    this.blastChest = new Vec3();
    this.blastNormal = new Vec3();
    this.dropOrigin = new Vec3();
    this.dropRay = { flight: true, whole: true, normalOut: this.blastNormal, maxDistance: 0 };
    this.blastHit = {};
    this.blastIgnore = null;
    this.blastProp = null;
    this.blastEnemies = [];
    this.blastProps = combat.cover?.breakables?.filter(r => [r.breakable.by].flat().includes("blast")).map(collider => ({ collider })) ?? [];
    for (const v of world.vehicles ?? []) if (v.collider?.hp !== undefined) this.blastProps.push(v);
    this.blastDistance = ({ position: p }) => this.blastMetric(this.blastArea, this.blastChest.set(p.x, p.y + CHEST_HEIGHT, p.z));
    this.byBlastDistance = (a, b) => this.blastDistance(a) - this.blastDistance(b);
    this.blastTrace = { skip: r => r === this.blastIgnore || r === this.blastProp };
    this.velocity = new Vec3();
    this.angular = new Vec3();
    this.groundNormal = new Vec3(0, 1, 0);
    this.spin = new Vec3();
    this.capped = new Vec3();
    this.impactListeners = new Map();
    this.onImpact = handle => this.impact(handle);
    this.cooldown = 0;
    this.physics = null;
    this.disposed = false;
    this.aiming = false;
    this.windup = 0;
    this.thrownAge = Infinity;
    this.fire = new FireFields(combat, FIRE_RADIUS, view?.fire(FIRE_RADIUS));
    // The raid's shared physics world (rules/game/raid-physics.js), which steps it.
    const raid = combat.ai.physics;
    this.prepared = (raid?.prepared ?? Promise.resolve()).catch((error) => console.warn("[REEDLINE PHYSICS]", error));
    raid?.whenReady(physics => {
      if (this.disposed) return;
      this.physics = physics;
      this.ballPool = physics.reserveBalls?.(capacity, BALL);
      if (arcCapacity) this.arcPool = physics.reserveBalls?.(arcCapacity, SHELL);
    });
  }

  get ready() { return Boolean(this.physics); }

  get canThrow() {
    const { combat } = this, { player } = combat;
    return Boolean(this.physics) && this.cooldown <= 0 && !combat.dead && !player.rolling && !player.sprinting &&
      !player.operating && !player.inventoryOpen && (!spends(this.heldFrom) || combat.session.count(this.held) > 0);
  }

  // A view throw shares its aim and velocity between hip and preview.
  plan(quick = false, out = { origin: new Vec3(), velocity: new Vec3(), time: 0 }) {
    const { combat } = this, p = combat.player.position,
      yaw = combat.player.yaw,
      origin = throwOrigin(p, yaw, out.origin), view = combat.frameInput?.thirdPerson && this.frag.view, beam = combat.input?.aimBeam;
    if (view && beam) {
      const ray = aimBeamRay(beam, 0, 0, this.viewRay ||= { origin: new Vec3(), direction: new Vec3() });
      return viewThrowVelocity(ray.direction, view, out);
    }
    const aim = combat.aim.sampleTarget(false, true, this.aimTarget);
    const { dx, dz, reach } = throwReach(origin, aim, yaw, quick, this.reach);
    const floorY = this.floorHeight(origin.x + dx, origin.z + dz);
    return throwVelocity(origin, dx, dz, reach, floorY, quick, out);
  }

  // A grenade taken out is held (as its kind) until thrown or put away.
  // from: "quick" (a 3-6 slot) or "random" (G); the HUD focuses that slot.
  // "trial" (the shelter's range rack) needs none owned and stays in hand.
  hold(kind = "grenade", from = "quick") {
    if (spends(from) && this.combat.session.count(kind) <= 0) return;
    // The gun goes away while a grenade is in hand.
    this.combat.stowForGrenade?.();
    this.held = kind;
    this.heldFrom = from;
  }
  // G: the training range's grenade while one was taken there (trialKind),
  // else a random owned one, never the kind already in hand (each press
  // swaps it while there is another).
  holdRandom() {
    if (this.trialKind) return this.hold(this.trialKind, "trial");
    const owned = GRENADE_KINDS.filter((kind) => this.combat.session.count(kind) > 0),
      other = owned.filter((kind) => kind !== this.held),
      pool = other.length ? other : owned;
    if (pool.length) this.hold(pool[Math.floor(simulationRandom() * pool.length)], "random");
  }
  cancel() {
    this.held = false;
    this.aiming = false;
    combatEvent(this.combat, "grenade.previewVisible", false);
  }
  // Right button held: aim (pin pulled, arc and blast radius shown). A left
  // click throws at the cursor, aimed or not; the buttons then stay locked
  // (combat.grenadeInputLock) so the click fires nothing else.
  aim(aiming, click) {
    const can = this.canThrow;
    if (aiming && can) {
      if (!this.aiming && this.heldFrom !== "call") playerSound(this.combat, "pin", 0.9); // a call's beacon has no pin
      this.aiming = true;
      combatEvent(this.combat, "grenade.preview", this.plan(false, this.planData), this.held);
    } else {
      this.aiming = false;
      combatEvent(this.combat, "grenade.previewVisible", false);
    }
    if (!click || !can) return;
    if (!this.aiming && this.heldFrom !== "call") playerSound(this.combat, "pin", 0.9);
    if (!this.throw(!this.aiming)) return;
    this.thrownAge = 0;
    this.combat.grenadeInputLock = true;
    if (this.heldFrom !== "trial") this.held = false;
    this.aiming = false;
    combatEvent(this.combat, "grenade.previewVisible", false);
  }

  // Wind up to the forward swing. Let the wrist follow the instant launch.
  poseClip() {
    const c = THROW_CLIP, windup = this.frag.view?.windupAt ?? c.windupAt;
    const release = windup + this.thrownAge * c.releaseSpeed;
    if (release >= c.end && !this.windup) return null;
    return { action: "throw", clipTime: release < c.end ? release : windup * smooth(0, 1, this.windup), clipUpper: true };
  }
  // The reticle stays up through a throw's twist (aim-rig drawGrenade).
  get reticleShown() {
    return Boolean(this.held) || this.combat.frameInput.now - (this.thrownAt ?? -Infinity) < THROW_TWIST_SECONDS * 1000;
  }
  throw(quick = false) {
    const { combat } = this, { player, session } = combat;
    if (!this.physics || !this.records.free.length || this.cooldown > 0 || combat.dead || player.rolling ||
        player.inventoryOpen || player.operating ||
        (!combat.freeFire && spends(this.heldFrom) && !session.consume(this.held, 1))) return false;
    this.cooldown = GRENADE.cooldown;
    this.thrownAt = this.combat.frameInput.now;
    this.thrownKind = this.held;
    if (!this.launch(this.held, player, this.plan(quick, this.planData))) return false;
    combat.ai.audio.weapon("reload-start", "grenade", 0.6);
    playerSound(combat, "line", "throw");
    combatEvent(combat, "hud.quick");
    combat.shield?.open();
    return true;
  }

  throwFrom(actor, target, attack) {
    if (!this.physics || !this.records.free.length) return false;
    const { spec } = attack, p = actor.position, plan = this.planData;
    const yaw = Math.atan2(target.x - p.x, target.z - p.z);
    const origin = throwOrigin(p, yaw, plan.origin);
    const { dx, dz, reach } = throwReach(origin, target, yaw, false, this.reach, spec.range);
    throwVelocity(origin, dx, dz, reach, this.floorHeight(origin.x + dx, origin.z + dz), false, plan);
    if (!this.launch("grenade", actor, plan, attack)) return false;
    actor.face(yaw);
    this.combat.ai.audio.weapon("reload-start", "grenade", 0.6, actor.position);
    return true;
  }

  planArc(origin, target, distance, spec) {
    const plan = this.planData;
    return this.physics && lobVelocity(origin, target, distance, spec, plan, this.physics.step) && plan.time <= spec.fuse ? plan : null;
  }
  launchArc(plan, target, attack) {
    if (!this.records.free.length || !this.launch(attack.spec.shell, this.combat.player, plan, attack, this.arcPool, target)) return false;
    if (attack.spec.launchSound) this.combat.ai.audio.weapon?.("shot", attack.spec.launchSound, .82, plan.origin);
    return true;
  }

  launch(kind, source, { origin, velocity, time }, attack = null, pool = this.ballPool, target = null) {
    const { combat } = this;
    const spin = throwSpin(velocity, simulationRandom, this.spin);
    const handle = pool ? this.physics.takeBall(pool, origin, velocity, spin)
      : this.physics.addBall({ position: origin, velocity, spin, ...(attack?.spec.shell ? SHELL : BALL) });
    if (handle == null) return false;
    const grenade = this.records.take();
    grenade.kind = kind;
    grenade.source = source;
    grenade.attack = attack;
    grenade.call = CALLS[kind] ? kind : null;
    grenade.handle = handle;
    grenade.fuse = attack?.spec.fuse ?? (grenade.call || attack || this.frag.fuseAfterLanding !== undefined ? Infinity : this.frag.fuse);
    if (attack?.spec.impact) grenade.fuse = Math.min(grenade.fuse, time + 1 / 60);
    grenade.fuseTotal = attack?.spec.impact ? grenade.fuse : attack?.spec.fuse;
    grenade.linger = undefined;
    grenade.called = false;
    grenade.landed = grenade.anchor = grenade.surface.record = null;
    grenade.lastClink = 0;
    grenade.bounceSounds = GRENADE.bounceSounds;
    grenade.lastBounceSound = -Infinity;
    grenade.id = combatId(combat, grenade, true);
    grenade.from.copy(origin); grenade.drawn.copy(origin);
    grenade.previous.copy(origin); grenade.current.copy(origin);
    // Only the spawn event carries the predicted strike. The ball still collides en route.
    const start = target ? { x: origin.x, y: origin.y, z: origin.z, target } :
      !attack && source === combat.player && this.frag.view ?
        { x: origin.x, y: origin.y, z: origin.z, thrower: source.eventActor } : origin;
    combatEvent(combat, "grenade.create", grenade.id, grenade.kind, start, attack?.spec.blast?.radius);
    this.impactListeners.set(handle, grenade);
    const contact=grenade.call || (!attack && ITEMS[kind]?.throwable==="blast");
    this.physics.onImpact(handle, this.onImpact, this.frag.view && contact ? grenade.surface : null);
    this.live.push(grenade);
    return true;
  }

  impact(handle) {
    const grenade = this.impactListeners.get(handle), { combat } = this, now = combat.elapsed;
    if (!grenade || now - grenade.lastClink < 0.12) return;
    if (grenade.attack?.spec.impact) { grenade.fuse = 0; return; }
    const level = grenade.lastClink ? .31 : .5;
    grenade.lastClink = now;
    const at = this.physics.position(handle, this.impactAt);
    // A support beacon locking to a chassis has its own metal latch.
    if (!(grenade.call && grenade.surface.record?.kind === "vehicle")) combat.ai.audio.clink?.(level, at);
    if (grenade.bounceSounds > 0 && now - grenade.lastBounceSound > GRENADE.bounceSoundGap) {
      grenade.bounceSounds--;
      grenade.lastBounceSound = now;
      combat.ai.sounds.emit(at, GRENADE.bounceSoundRange, "grenade", grenade.source);
    }
  }

  releaseBall(g) {
    this.impactListeners.delete(g.handle);
    this.physics.remove(g.handle);
    g.handle = null;
  }
  retire(index, grenade, event) {
    this.live.splice(index, 1);
    if (grenade.handle != null) this.releaseBall(grenade);
    combatEvent(this.combat, event, grenade.id);
    if (!this.view && !grenade.call) this.combat.eventObjects?.delete(grenade.id);
    grenade.source = grenade.attack = grenade.anchor = grenade.surface.record = null;
    this.records.release(grenade);
  }

  // Lifecycle: physics, fuse and blast at the fixed step.
  fixedUpdate(step) {
    this.fire.fixedUpdate(step);
    for (let i = this.fallBlasts.length - 1; i >= 0; i--) {
      const actor = this.fallBlasts[i];
      if ((actor.fallBlastLeft -= step) > 1e-8) continue;
      this.fallBlasts.splice(i, 1);
      const { x, z } = actor.position;
      this.explode(this.fallBlastAt.set(x, this.floorHeight(x, z) + CHEST_HEIGHT, z),
        actor.profile.fallBlast, { source: actor, enemies: true });
    }
    if (!this.physics || !this.live.length) return;
    for (let i = this.live.length - 1; i >= 0; i--) {
      const g = this.live[i], t = g.current, sticky = g.call && this.frag.view, landed = g.landed;
      g.previous.copy(t);
      if (g.handle != null) {
        t.copy(this.physics.position(g.handle, t));
        this.physics.rotation(g.handle, g.rotation);
        if (sticky ? attachBeacon(this.combat,g) :
            g.surface.record && this.combat.cover.catchGrenade(g,this.afterLanding(g))) this.releaseBall(g);
      } else if (g.anchor && !beaconPoint(g.anchor, t, this.combat.ai.world)) g.anchor = null;
      else if (g.surface.record) this.combat.cover.settleGrenade(g,step);
      combatEvent(this.combat, "grenade.capture", g.id, t, g.rotation);
      const resting = g.handle == null || sticky ? g.landed : !g.attack?.spec.impact && this.settle(g, t, step);
      if (resting && g.call && !g.called) {
        g.called = true;
        const call = CALLS[g.call];
        g.fuse = g.fuseTotal = beaconDelay(call);
        this.onBeaconLanded?.(g);
        if (call.activationIncludesCast) continue;
      }
      if (this.afterLanding(g) !== undefined && !landed && g.landed) continue;
      g.fuse -= step;
      if (g.fuse > 0) continue;
      const at = this.at.set(t.x, sticky ? t.y : t.y + 0.2, t.z);
      // Stay lit until the cast's first hit, or burn away if unspent.
      if (g.call && g.linger === undefined) {
        g.linger = this.onBeaconCall?.(g.call, at, g.from, g.anchor) ?? 0;
        if (g.linger === false) {
          this.retire(i, g, "grenade.burn");
          continue;
        }
      }
      if (g.call && (g.linger -= step) > 0) continue;
      const { attack, call, kind } = g;
      this.retire(i, g, "grenade.remove");
      if (call) continue;
      if (attack) {
        this.explode(at, attack.spec.blast, attack.blastOptions);
        attack.exploded?.();
      } else if (ITEMS[kind]?.throwable === "fire") this.fire.ignite(at);
      else this.explode(at);
    }
  }

  // Its fuse counted from the first landing (s; undefined: from the throw): an
  // enemy's throw by its spec, her own grenade by the game's grenadeRules.
  afterLanding(g) {
    return g.attack ? g.attack.spec.fuseAfterLanding : g.call ? undefined : this.frag.fuseAfterLanding;
  }
  settle(g, t, step) {
    const physics = this.physics, h = g.handle, view = !g.attack && this.frag.view;
    const supported = view || g.attack || this.afterLanding(g) !== undefined ? physics.supportedOnSurface?.(h, view ? this.groundNormal : null) : undefined;
    if ((view || !g.landed) && !(supported ?? !aboveFloor(t.y, this.floorHeight(t.x, t.z)))) return;
    const v = physics.velocity(h, this.velocity), first = !g.landed;
    if (first) {
      g.landed = rollLanding(t, v, g.landing);
      const after = this.afterLanding(g);
      if (after !== undefined) g.fuse = g.fuseTotal = after;
    }
    const w = physics.angularVelocity(h, this.angular);
    const left = view ? surfaceRoll(view, v, first, step, this.groundNormal) : rollLeft(g.landed, t);
    if (view) {
      if (left < 1) physics.setVelocity(h, v);
    } else {
      const capped = rollVelocity(g.landed, left, v, this.capped);
      if (capped) physics.setVelocity(h, capped);
    }
    physics.setAngularVelocity(h, rollSpin(w, left, this.spin));
    return g.call && !g.called && Math.hypot(v.x, v.y, v.z) < BEACON_STILL;
  }

  // Lifecycle: aim input, interpolated grenade meshes, blast flash.
  update(dt, life) {
    const { input } = this.combat;
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.windup = this.aiming ? Math.min(1, this.windup + dt / THROW_CLIP.windupSeconds) : 0;
    this.thrownAge += dt;
    this.fire.update(dt);
    combatEvent(this.combat, "grenade.effects", dt);
    // Every G press draws again.
    if (input.consume("KeyG") && !this.combat.player.operating) this.holdRandom();
    const holding = input.active && !input.uiBlocked && Boolean(this.held);
    this.aim(holding && input.buttons.has(2), holding && input.clicks.some((c) => c.button === 0));
    this.drawFrame(dt, life);
  }
  drawFrame(dt, life) {
    const e = this.combat.events?.take("grenade.draw", this.combat.eventActor ?? "combat");
    if (!e) return;
    e.a = dt; e.b = life.alpha; e.c = life.fixedStep;
    const live = e.live ||= []; trim(live, this.live.length);
    for (let i = 0; i < this.live.length; i++) {
      const g = this.live[i], out = live[i] ||= {};
      out.id = g.id; out.fuse = g.fuse; out.fuseTotal = g.fuseTotal;
      for (const axis of AXES) g.drawn[axis] = g.previous[axis] + (g.current[axis] - g.previous[axis]) * life.alpha;
    }
  }
  // Overhead hits share damage and armour rules, but project onto the ground.
  // Their cast owns the effects. Only a detonation has pressure and hits cover.
  explode(center, blast = this.frag, { ignore = null, normal, source = this.combat.player,
    enemies = this.ballistics.friendlyFire || source === this.combat.player || !!source.combat } = EMPTY_OPTIONS) {
    const { combat, blastArea: zone, blastChest: chest, blastHit: hit, blastEnemies } = this, { ai, player } = combat, { overhead } = blast;
    const floorY = overhead ? center.y : this.floorHeight(center.x, center.z);
    hit.burstHeight = center.y - floorY;
    zone.x = center.x; zone.y = center.y; zone.z = center.z;
    zone.shape = overhead ? "round" : "sphere";
    this.blastMetric = overhead ? groundDistance : sphereDistance;
    zone.radius = shockwaveRadius(blast, combat.damage.staggerRule?.blast);
    this.blastIgnore = overhead ? null : ignore;
    hit.source = source; hit.sourceId = source.eventActor ?? "player";
    hit.from = overhead ? this.dropOrigin.set(center.x, center.y + 40, center.z) : center;
    hit.blast = overhead ? null : blast;
    hit.push = overhead ? null : FALL_PUSH.blast;
    if (enemies) {
      const vertical = blast.vertical && this.ballistics.exact;
      for (const enemy of ai.enemies) {
        if (!enemy.alive || enemy === ignore) continue;
        chest.copy(enemy.position).y += CHEST_HEIGHT;
        // A large candidate still needs a direct drop through its turned hit volumes.
        if (vertical) zone.margin = enemy.bodyProfile?.radius ?? 0;
        if (shapeOverlaps(zone, chest)) blastEnemies.push(enemy);
      }
      zone.margin = 0;
      if (!overhead) blastEnemies.sort(this.byBlastDistance);
      for (const enemy of blastEnemies) this.blastDamage(enemy, blast, this.blastDistance(enemy), true, vertical);
      blastEnemies.length = 0;
    }
    const thirdPerson = rulesOf(ai.map).thirdPerson;
    for (const target of ai.players ?? ai.activePlayers ?? [player]) {
      if (target.dead || target.extracted) continue;
      const distance = this.blastDistance(target);
      // A passenger takes the wreck's own blast, not the hit already absorbed by the hull.
      if ((overhead || !target.damageBody || target.damageBody === ignore) && distance < zone.radius)
        this.blastDamage(target, blast, distance, false);
      if (overhead || thirdPerson) continue; // Each screen samples blastKick at draw time.
      const owner = target.combat ?? combat;
      owner.quake = Math.min(0.25, owner.quake + Math.max(0, 0.2 * (1 - distance / 22)));
    }
    if (overhead) return;
    this.blastObjects(center, blast, false, zone.radius);
    this.blastIgnore = null;
    soundBlast(ai.audio, center, blast, this.blastDistance(player));
    combatEvent(this.combat, "grenade.explode", center, floorY, blast, normal);
  }
  blastObjects(center, blast, impulseOnly = false, reach = shockwaveRadius(blast, this.combat.damage.staggerRule?.blast)) {
    const { combat, blastChest: point } = this;
    for (const v of this.blastProps) {
      const r = v.collider, hp = r.hp;
      if (r === this.blastIgnore || r.disabled || hp <= 0 || (impulseOnly && !v.body)) continue;
      closestBodyPoint(r, center, point);
      const distance = sphereDistance(center, point);
      const pushOnly = impulseOnly || distance >= blast.radius;
      const shear = !impulseOnly && r.breakable?.shear;
      if (distance >= reach || (pushOnly && !v.body && !shear)) continue;
      this.blastProp = r;
      if (distance > 1e-6 && combat.ai.sight.traceSolid(center, point, this.blastTrace)) continue;
      if (!pushOnly || shear) combat.cover.blast(r, center, blast, distance, reach);
      if (v.body && r.hp > 0 && combat.damage.staggerRule?.blast) blastVehicle(v, center, point, distance, blast, reach);
    }
    this.blastProp = null;
  }
  blastDamage(target, blast, distance, enemy, vertical = false) {
    const { blastHit: hit, blastChest: chest } = this;
    let contact;
    if (vertical) {
      const height = target.bodyProfile?.height ?? CHEST_HEIGHT;
      this.dropOrigin.copy(hit.from).y += height;
      this.dropRay.maxDistance = height + CHEST_HEIGHT;
      if (target.hitPose) contact = intersectPose(bulletBody(this.ballistics, target), this.dropOrigin, DOWN, this.dropRay);
      if (!contact && distance >= blast.radius) return;
      if (contact) distance = 0;
    }
    if (distance >= this.blastArea.radius) return;
    const block = !blast.overhead && this.combat.ai.sight.traceSolid(hit.from, chest, this.blastTrace);
    if (block && block.t <= 0.98) return;
    const rule = this.combat.damage.staggerRule;
    hit.pushScale = blast.overhead ? 0 : blastPushScale(distance, blast, rule?.blast);
    if (distance >= blast.radius) return shockwaveStep(target, hit, rule,
      (this.blastArea.radius - distance) / (this.blastArea.radius - blast.radius));
    hit.target = target; hit.raw = blastDamage(distance, blast);
    hit.location = contact?.part; hit.head = contact?.part === "head"; hit.weakPoint = contact?.weakPoint;
    hit.tier = (distance > (blast.innerRadius ?? Infinity) ? blast.outerTier : undefined) ?? blast.tier ?? null;
    hit.stagger = blast.stagger;
    if (enemy && blast.overhead) hit.normal = this.blastNormal.set(0, 1, 0);
    else hit.normal = contact?.normal ?? (enemy ? this.blastNormal.copy(hit.from).sub(chest).normalize() : null);
    this.combat.damage.deal(hit);
  }

  // Lifecycle: raid teardown.
  onDestroy() {
    this.disposed = true;
    this.live.length = 0;
    this.records.clear();
    this.impactListeners.clear();
    this.physics = null;
    this.fire.dispose();
    this.view?.dispose();
  }
}
