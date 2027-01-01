import { trim } from '../../engine/lib/object-shape.js';
import { MELEE_SLOT } from '../../content/inventory/items.js';
import { combatId } from './combat-events.js';
import { copyViewValues } from './view-events.js';
import { vehicleDisplayPose } from '../game/vehicle-body.js';

const CHANNEL_FIELDS = ['title', 'remaining', 'duration', 'outsideRemaining'];
const DOOR_FIELDS = ['id', 'open', 'locked', 'progress', 'swing'];
const VEHICLE_FIELDS = ['doors', 'lifts', 'x', 'y', 'z', 'yaw', 'pitch', 'roll', 'speed'];
const SESSION_FIELDS = ['health', 'bleeding', 'worldMinutes'];
const WEAPON_VALUES = ['instance', 'handling'];
const WEAPON_STATUS = ['reloading', 'reloadShown', 'reloadRemaining', 'reloadDuration', 'dry', 'shotAge', 'reloadCast'];
const ACTOR_SETUP = ['route', 'profile', 'gear', 'bodyProfile'];
const ACTOR_POSE = ['pose'];
const PARTY_POSE = ['action', 'clipTime', 'clipUpper', 'hand', 'holdInHand', 'gunPose'];
// The seat travels with its rider's vehicleIndex on the same reliable update.
// The authority keeps the reverse references and pending door reservations.
const PARTY_ACTOR = ['facingCamera', 'healing', 'inventoryOpen', 'operating', 'painTime', 'phase', 'pinX', 'pinZ', 'sprintToggle', 'stamina', 'exhausted', 'vehicleSeat'];
const PARTY_ENEMY = ['actualMovementSpeed', 'advancedThisFrame', 'aimTell', 'attackIntent', 'canSee', 'combatSearching',
  'corpseSearch', 'crowdYield', 'firePhase', 'firingStance', 'meleeWinding', 'perceptionReason', 'reloading',
  'seesBox', 'signalWindup', 'signaling', 'turningToTarget', 'waitingForAlly', 'yieldedThisFrame'];
const COMBAT_VALUES = ['hurtSource', 'melee'];
const AIM_VALUES = ['screen', 'profile', 'landing'];
const VITAL_VALUES = ['treatment'];
const VITAL_STATUS = ['dead', 'armor', 'helmet', 'medkits', 'bandages'];
const RESOURCE_VALUES = ['breakable'];

// Presentation records deliberately exclude navigation, perception caches,
// collision engines, callbacks and rule owners. The actor row owns transforms.
function scalars(out, source) {
  for (const key in source) {
    if (key === "view") continue;
    const value = source[key];
    if (value === null || typeof value === 'number' || typeof value === 'boolean' || typeof value === 'string') out[key] = value;
  }
  return out;
}
function values(out, source, keys) {
  for (const key of keys) {
    const value = source[key];
    if (value && typeof value === 'object') copyViewValues(out[key] ||= Array.isArray(value) ? [] : {}, value);
    else out[key] = value;
  }
  return out;
}
export class WorkerViewState {
  constructor(sim, playerIndex = 0, coop = false, stable = new WeakSet()) {
    this.sim = sim;
    this.playerIndex = playerIndex;
    this.coop = coop;
    this.indices = new WeakMap();
    this.weaponRules = new WeakMap();
    this.stable = stable;
    this.channel = {};
    this.state = { actors: [], resources: [], weapons: [], enemyWeapons: [], combat: {}, aim: {}, vitals: {},
      grenades: {}, box: {}, shield: {}, runtime: {}, mission: { readiness: {}, requirements: {} }, input: {}, world: { doors: [], vehicles: [] }, sessionFrame: {} };
  }
  weapon(out, source) {
    scalars(out, source);
    values(out, source, WEAPON_VALUES);
    // WeaponCycle replaces the effective rule record when its inputs change.
    // Share the plain-data copy while that rule record is current.
    const rules = source.rules;
    let snapshot = rules && this.weaponRules.get(rules);
    if (rules && !snapshot) {
      snapshot = {};
      copyViewValues(snapshot, rules);
      this.weaponRules.set(rules, snapshot);
      this.stable.add(snapshot);
    }
    out.rules = snapshot;
    if (out.instance) out.instance.reserve = source.instance.reserve;
    for (const key of WEAPON_STATUS) out[key] = source[key];
    // Slide and pump animations are over. Don't send a running idle
    // stopwatch for every weapon in the field to every guest.
    if (this.playerIndex && out.shotAge > 1) out.shotAge = 1;
  }
  // All guests see the same actor records and resource IDs. Per-listener
  // visibility travels in the transform packet, inventory below stays personal.
  fillActors(s, own, out) {
    const c = own.combat;
    trim(out.actors, s.snapshot.actors.length);
    for (let i = 0; i < s.snapshot.actors.length; i++) {
      const actor = s.snapshot.actors[i];
      const id = actor.eventActor ?? actor.id;
      const a = out.actors[i]?.id === id ? out.actors[i] : (out.actors[i] = {});
      const first = a.id === undefined;
      if (this.playerIndex) values(a, actor, i < s.snapshot.header.players ? PARTY_ACTOR : PARTY_ENEMY);
      else scalars(a, actor);
      a.team = actor.team;
      if (!this.playerIndex || i < s.snapshot.header.players) a.yaw = actor.yaw;
      // On guests the enemy's heading is already in the transform row. The
      // remaining speed drives presentation only. Avoid streaming float jitter.
      else if (a.actualMovementSpeed > 0) a.actualMovementSpeed = Math.ceil(a.actualMovementSpeed * 100) / 100;
      // Several packets can arrive before the view assembles a new actor.
      // Keep setup on the decoded row without walking or resending it.
      if (first) {
        values(a, actor, ACTOR_SETUP);
        for (const key of ACTOR_SETUP) if (a[key] && typeof a[key] === 'object') this.stable.add(a[key]);
      }
      values(a, actor, ACTOR_POSE);
      a.profileInert = actor.profile?.inert;
      a.vehicleIndex = s.query.vehicles.indexOf(actor.vehicle);
      if (this.coop && i < s.snapshot.header.players) a.remoteForced = Boolean(actor.forced || actor.passage);
      a.id = id;
      if (actor.dodge) a.justDodged = actor.dodge.state.justDodged;
    }
    trim(out.enemyWeapons, c.enemyFire.records.length);
    for (let i = 0; i < c.enemyFire.records.length; i++) {
      const r = c.enemyFire.records[i];
      const w = out.enemyWeapons[i] ||= {};
      w.id = r.enemy.id; w.runtime = combatId(s.combat, r.runtime);
    }
    let index = 0;
    for (let i = 0; i < (this.coop ? s.playerStates.length : 1); i++) {
      const owner = this.coop ? s.playerStates[i] : own;
      for (const [id, object] of owner.combat.eventObjects) {
        const r = out.resources[index]?.id === id ? out.resources[index] : (out.resources[index] = {});
        index++;
        if (object.instance) {
          this.weapon(r, object);
          r.runtimeId = combatId(owner.combat, object.runtime);
        } else { scalars(r, object); values(r, object, RESOURCE_VALUES); }
        let indices = this.indices.get(object);
        if (!indices) { indices = [s.query.records.indexOf(object), s.query.dynamic.indexOf(object)]; this.indices.set(object, indices); }
        r.worldIndex = indices[0]; r.dynamicIndex = indices[1];
        r.id = id;
      }
    }
    out.resources.length = index;
  }
  fill(shared) {
    const s = this.sim, own = s.playerStates[this.playerIndex], c = own.combat, out = this.state;
    out.scenarioToken = s.scenarioToken;
    out.inBattle = !!own.player.inBattle;
    out.switches ||= {};
    for (const [id, on] of s.switches.state) out.switches[id] = on;
    out.players ||= [];
    trim(out.players, s.playerStates.length);
    for (const state of s.playerStates) {
      const frame = out.players[state.index] ||= {};
      frame.id = state.player.eventActor;
      if (state.player.mounting) frame.mount = s.query.vehicles.indexOf(state.player.mounting);
      else if (frame.mount != null) frame.mount = null;
      if (state.player.fishing) copyViewValues(frame.fishing ||= {}, state.player.fishing);
      else if (frame.fishing) frame.fishing = null;
      frame.active = state.input.active; frame.blurred = state.input.blurred;
      frame.extracted = Boolean(state.player.extracted);
      if (frame.extracted) frame.launchSeat = state.player.launchSeat;
      frame.disconnected = Boolean(state.disconnected);
      if (this.coop) {
        const { combat, player } = state;
        frame.weapon = (combat.fists ? state.session.equipment[MELEE_SLOT]?.kind : combat.active?.instance.kind) ?? null;
        frame.offhand = combat.offhand?.instance.kind ?? null;
        frame.charge = combat.grenades.held || null;
        const hands = frame.hands ||= {};
        // Reuse the authority's action clock, including hold/cancel. Only
        // players need it, so the enemy transform packet stays unchanged.
        const upper = player.snapshotPose?.upper;
        // A strike is sent once as actor.animation. A late pose sample
        // must not restart the swing after impact or a weapon change.
        const strike = upper?.action && upper.action === combat.meleeStrike().action;
        values(hands, strike ? {} : upper ?? {}, PARTY_POSE);
        if (hands.gunPose?.shot > 1) hands.gunPose.shot = 1;
        if (hands.gunPose?.offShot > 1) hands.gunPose.offShot = 1;
      }
      // Guests receive their own visibility in CoopSnapshot's actor rows.
      if (!this.playerIndex && state.visibleEnemies) {
        const visible = frame.visible ||= [];
        let next = 0;
        for (const id of state.visibleEnemies) visible[next++] = id;
        visible.length = next;
      }
    }
    if (shared) {
      out.actors = shared.actors;
      out.enemyWeapons = shared.enemyWeapons;
      out.resources = shared.resources;
    } else this.fillActors(s, own, out);
    scalars(out.combat, c);
    out.combat.reinforcing = Boolean(c.reinforcing);
    values(out.combat, c, COMBAT_VALUES);
    out.combat.focusWeaponId = combatId(c, c.focusWeapon());
    out.combat.activeId = combatId(c, c.active);
    out.combat.offhandId = combatId(c, c.offhand);
    out.cover = this.coverSent ? null : { records: c.cover.records.filter(r => !r.deployCall).map(r => s.query.records.indexOf(r)),
      breakables: c.cover.breakables.filter(r => !r.deployCall).map(r => s.query.records.indexOf(r)) };
    this.coverSent = true;
    out.combat.channel = c.channel ? values(this.channel, c.channel, CHANNEL_FIELDS) : null;
    if (out.combat.channel) this.channel.exit = Boolean(c.channel.exit);
    scalars(out.aim, c.aim);
    values(out.aim, c.aim, AIM_VALUES);
    out.aim.displayedRadius = c.aim.displayedRadius;
    out.aim.reachShare = c.aim.reachShare;
    out.aim.spread = c.aim.spreadExtra();
    out.aim.target = c.aim.sampleTarget(false);
    (out.aim.recoil ||= {}).offset = c.aim.recoil.offset;
    scalars(out.vitals, c.vitals);
    values(out.vitals, c.vitals, VITAL_VALUES);
    out.vitals.healingPreview = c.vitals.healingPreview;
    for (const key of VITAL_STATUS) out.vitals[key] = c.vitals[key];
    scalars(out.grenades, c.grenades);
    out.grenades.reticleShown = c.grenades.reticleShown;
    out.grenades.ready = c.grenades.ready;
    scalars(out.box, c.box); scalars(out.shield, c.shield);
    out.shield.isCarried = c.shield.carried();
    out.world.staticRevision = s.query.staticRevision; out.world.surfaceStates = s.query.surfaceStates;
    trim(out.world.doors, s.query.doors.length);
    for (let i = 0; i < s.query.doors.length; i++) {
      const d = s.query.doors[i], target = out.world.doors[i] ||= { record: {} };
      values(target, d, DOOR_FIELDS); copyViewValues(target.record, d.record);
    }
    trim(out.world.vehicles, s.query.vehicles.length);
    for (let i = 0; i < s.query.vehicles.length; i++) {
      const v = s.query.vehicles[i];
      const pose = own.input.frame?.thirdPerson ? vehicleDisplayPose(v) : v;
      values(scalars(out.world.vehicles[i] ||= {}, v), pose, VEHICLE_FIELDS);
      if (v.spec?.hp != null) out.world.vehicles[i].hullHp = Math.max(0, Math.ceil(v.collider?.hp ?? v.spec.hp));
    }
    const session = own.session, mission = own.mission;
    scalars(out.runtime, own.runtime);
    out.runtime.zoneActive = own.runtime.zoneActive;
    scalars(out.mission, mission);
    out.mission.mission = mission.mission; out.mission.exits = mission.exits;
    for (const e of mission.exits) {
      out.mission.readiness[e.id] = mission.exitReady(e);
      out.mission.requirements[e.id] = mission.requirement(e);
    }
    let weaponIndex = 0;
    for (const w of c.weapons.values()) {
      const pair = out.weapons[weaponIndex++] ||= [];
      pair[0] = w.instance.id; pair[1] = combatId(c, w);
    }
    out.weapons.length = weaponIndex;
    out.input.active = own.input.active;
    out.input.blurred = own.input.blurred;
    let containers = 0;
    for (const key in session.raid?.containers) if (Object.hasOwn(session.raid.containers, key)) containers++;
    // A squadmate swapping a gun changes the shared drop without changing
    // this player's inventory revision or the number of containers.
    const drops = session.raid?.dropRevision;
    out.session = this.revision !== session.revision || containers !== this.containers || drops !== this.drops
      ? session.snapshot() : null;
    this.revision = session.revision; this.containers = containers; this.drops = drops;
    values(out.sessionFrame, session, SESSION_FIELDS);
    out.sessionFrame.elapsed = session.raid?.elapsed;
    return out;
  }
}
