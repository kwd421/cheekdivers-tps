import { Vec3 } from '../../engine/lib/math/vec3.js';
import { PlayerInput } from '../../rules/simulation/player-input.js';
import { SightQuery } from '../../rules/game/sight.js';
import { actorFrame } from './actor-snapshot.js';
import { createHitVolumeSource } from '../../rules/simulation/hit-volumes.js';
import { GRENADE } from '../../rules/simulation/grenade-rules.js';
import { FIRE } from '../../content/simulation/burn.js';
import { syncPartyActor } from './party-actors.js';
import { ACTOR_ROW } from '../../rules/simulation/actor-snapshot.js';
import { ROLL_RULES } from '../../rules/simulation/roll.js';
import { rulesOf } from '../../content/games/rules-of.js';

export function createWorkerMirror({ target: m, setup, session, boot }) {
  const packet = boot.packet, state = packet.state;
  m.worker = boot; boot.mode = m; m.replayInput = true;
  m.session = session; m.localPlayerIndex = 0;
  m.commands = [new PlayerInput()];
  m.snapshot = { header: packet.header, data: packet.rows || new Float64Array(packet.buffer), fill() {} };
  m.runtime = { frameInput: { movement: { yaw: 0 } }, zoneActive: true, elapsed: 0 };
  const command = (path, ...args) => boot.command(path, args);
  m.sendRuleCommand = command;
  // The worker's simulation owns the map switches; the display keeps their state.
  m.switches = { state: {}, ids: Object.keys(state.switches), on: id => m.switches.state[id],
    toggle: id => command('switches.toggle', id) };
  Object.assign(m.runtime, { toast: text => command('runtime.toast', text), whistle: () => command('runtime.whistle') });
  const selected = boot.playerIndex || 0;
  const party = m.players = [];
  for (let i = 0; i < packet.header.players; i++) {
    const member = actor(state.actors[i], m, i);
    // Match the ready room before the local player is swapped to index zero.
    member.playerIndex = i;
    member.squadName = i ? `참가자 ${i + 1}` : "호스트";
    member.view = setup.player(m, i); member.view.bind(member);
    // The game's dodge (rules.dodge: the third-person dive), drawn by its own rules.
    member.dodge = { state: { justDodged: 0, rules: rulesOf(m.map).dodge ?? ROLL_RULES }, view: member.view.roll(member) };
    member.setPose = (name, phase) => member.view.pose(name, phase, {});
    member.dispose = () => member.view.dispose();
    if (i !== selected) m.render.scene.add(member.root);
    party.push(member);
  }
  // Keep input and local presentation at index zero; snapshot rows retain
  // their authority order and are looked up by actor ID.
  const player = m.player = party[selected];
  party[selected] = party[0]; party[0] = player;
  m.partyById = new Map(party.map(member => [member.id, member]));
  player.input = m.commands[0];
  player.updateCameraRotation = dt => {
    if (player.dead || player.inventoryOpen || player.rolling) return;
    const input = m.input;
    if (input.isDown('BracketLeft')) m.render.yaw -= dt * 1.15;
    if (input.isDown('BracketRight')) m.render.yaw += dt * 1.15;
  };
  player.cancelPath = () => command('player.cancelPath');
  player.useItem = (...args) => command('player.useItem', ...args);
  setup.playerReady(m);
  const ai = m.ai = { map: m.map, world: m.query, player, players: m.players, session,
    enemies: [], actorsById: new Map(), sight: new SightQuery(m.query), spawnListeners: [], hearingEvent: {},
    onSpawn(fn) { this.spawnListeners.push(fn); },
    updateCues() { this.view.updateCues(this); },
    dispose() { this.view.dispose(this); },
  };
  ai.view = setup.ai(m);
  ai.assembleEnemy = (data, index) => actor(data, m, m.snapshot.header.players + index);
  ai.view.initialize(ai); ai.view.audio(ai, m.visibility);
  for (let i = packet.header.players; i < state.actors.length; i++) {
    const enemy = ai.assembleEnemy(state.actors[i], i - packet.header.players);
    ai.enemies.push(enemy); ai.actorsById.set(enemy.id, enemy);
    enemy.view.register(enemy);
  }
  ai.view.register(ai); ai.view.createCues(ai);
  setup.actors(m);
  const c = m.combat = { player, ai, session: boot.viewSession, input: m.commands[0], browserInput: m.input,
    eventObjects: new Map(), weapons: new Map(), vitals: {}, aim: {}, grenades: {}, box: {}, shield: {},
    enemyFire: { records: [], byId: new Map(), pauseTriggers: () => command('combat.enemyFire.pauseTriggers') }, cover: {},
    damage: { staggerRule: rulesOf(m.map).hitStagger ?? null },
    equipSlot: slot => command('combat.equipSlot', slot), useQuick: n => command('combat.useQuick', n),
    focusWeapon: () => c.eventObjects.get(c.focusWeaponId),
  };
  c.grenades.holdRandom = () => command('combat.grenades.holdRandom');
  if (globalThis.__REEDLINE_DEV_API__ && boot.inspect)
    c.grenades.explode = at => boot.inspect("explodeAt", [at.x, at.y, at.z]);
  c.aim.reset = () => command('combat.aim.reset');
  c.aim.refreshWeakTargets = () => {};
  c.aim.spreadExtra = () => c.aim.spread;
  c.aim.sampleTarget = () => new Vec3().copy(c.aim.target);
  c.aim.combat = c;
  c.shield.carried = () => c.shield.isCarried;
  applyWorkerState(m, packet);
  const ports = setup.combat(m);
  c.view = ports.presentation; c.view.bind(c);
  c.hudView = ports.hud(c);
  c.tracers = ports.tracers(c); c.tracers.createTracerPool();
  c.damage.presentation = ports.damage(c);
  c.cover.view = ports.cover(m.map);
  c.cover.view.bind(state.cover.records.map(i => m.query.records[i]), state.cover.breakables.map(i => m.query.records[i]));
  c.enemyFire.view = ports.enemyFire(c);
  c.weaponView = ports.equipment(c);
  for (const p of party) if (p !== player) syncPartyActor(p, state.players.find(s => s.id === p.id), c.weaponView);
  c.aim.view = ports.aim(c); c.aim.view.bind(c.aim);
  c.hudView.createHud();
  // Initial weapon events must mount models before feedback collects the body.
  m.events.records.push(...packet.events.filter(e => e.actor === 'combat' || e.type.startsWith('actor.')));
  m.runEventFrame();
  c.feedback = ports.feedback(c); c.meleeCues = ports.melee(c); c.justDodge = ports.justDodge(c);
  c.grenades.view = ports.grenades(c);
  c.grenades.fire = { view: c.grenades.view.fire(GRENADE.radius * FIRE.reach) };
  c.box.view = ports.box(c); c.shield.view = ports.shield(c);
  player.vitals = c.vitals;
  setup.combatReady(m); c.fluidDissolve = m.fluidDissolve;
  c.supportCalls = { view: setup.support(m) };
  setup.lifecycle(m);
  const inventoryView = setup.inventory(m);
  m.inventory = { session, view: inventoryView,
    updateVisuals: () => inventoryView.updateVisuals(), syncDroppedVisuals: () => inventoryView.syncDroppedVisuals(),
    dispose: () => inventoryView.dispose() };
  m.mission = { ...state.mission, view: setup.mission(m) };
  m.mission.view.initialize(state.mission.mission, state.mission.exits,
    e => Boolean(m.mission.readiness?.[e.id]), e => m.mission.requirements?.[e.id] || '');
  m.mission.dispose = () => m.mission.view.dispose();
  m.events.records.push(...packet.events.filter(e => e.actor !== 'combat' && !e.type.startsWith('actor.')));
  c.dispose = () => {
    for (const record of c.enemyFire.records) c.enemyFire.view.disposeWarning(record);
    c.aim.view.dispose(); c.feedback.dispose(); c.meleeCues.dispose(); c.justDodge.dispose();
    c.grenades.view.dispose(); c.grenades.fire.view.dispose();
    c.box.view.dispose(); c.shield.view.dispose(); c.view.dispose(c);
  };
  m.ready = Promise.resolve();
  return m;
}

function actor(data, m, row) {
  const a = { ...data, snapshot: m.snapshot, snapshotRow: row * ACTOR_ROW.length, snapshotYaw: data.yaw === undefined, threat: {}, navigator: {},
    motion: { transform: { position: new Vec3(), rotation: { x: 0, y: 0, z: 0 } } } };
  a.eventActor = a.id;
  a.hitPose = createHitVolumeSource({ profile: a.bodyProfile, transform: a.motion.transform, pose: a.pose });
  a.position = new Vec3();
  syncActor(a, data);
  return a;
}
export function syncActor(a, data) {
  const frame = actorFrame(a), row = a.snapshotRow;
  // The hit volume source holds the first pose object (actor()): a packet's
  // pose is copied into it, not swapped in.
  if (data) { const pose = a.pose; Object.assign(a, data); a.snapshotRow = row; if (pose && a.pose !== pose) a.pose = Object.assign(pose, data.pose); }
  if (a.profile && data) a.profile.inert = data.profileInert;
  if (a.snapshotYaw) a.yaw = frame.viewYaw;
  a.position.copy(frame.position);
  a.motion.transform.position.copy(frame.transform.position);
  Object.assign(a.motion.transform.rotation, frame.transform.rotation);
  a.alive = frame.alive; a.dead = !frame.alive; a.health = frame.health;
  a.visibleToPlayer = frame.visible; a.state = frame.state; a.rolling = frame.name === 'roll';
  a.crouched = frame.crouched; a.moving = frame.moving; a.sprinting = frame.sprinting;
  if (a.dodge && data) a.dodge.state.justDodged = data.justDodged;
}
export function applyWorkerState(m, packet, actorsOnly = false) {
  const s = packet.state, c = m.combat;
  const changed = packet.changed;
  m.snapshot.header = packet.header; m.snapshot.data = packet.rows || new Float64Array(packet.buffer);
  for (let i = 0; i < s.actors.length; i++) {
    const data = s.actors[i];
    let a = m.partyById.get(data.id) || m.ai.actorsById.get(data.id);
    if (!a) {
      a = m.ai.assembleEnemy(data, i - packet.header.players, true);
      m.ai.actorsById.set(data.id, a); m.ai.enemies.push(a);
      for (const listener of m.ai.spawnListeners) listener(a);
    }
    a.snapshotRow = i * ACTOR_ROW.length;
    syncActor(a, actorsOnly || changed && !changed(data) ? null : data);
    a.vehicle = m.query.vehicles[data.vehicleIndex] || null;
  }
  for (const p of s.players) {
    const member = m.partyById.get(p.id);
    if (!actorsOnly) {
      member.fishing = p.fishing;
      member.mounting = p.mount == null ? null : m.query.vehicles[p.mount];
    }
    if (!actorsOnly && p.hands) {
      member.partyGap = member.partyAge;
      member.partyAge = 0;
      member.partyHands = p.hands;
      member.partyCharge = p.charge;
    }
    if (p.extracted) member.launchSeat = p.launchSeat;
    if (member === m.player) member.extracted = p.extracted;
    else if (c.weaponView) syncPartyActor(member, p, c.weaponView);
  }
  if (actorsOnly) return;
  m.player.inBattle = s.inBattle;
  const session = s.session ?? packet.session;
  if (session) {
    m.session.restore(session);
    packet.session = null;
  }
  m.session.health = s.sessionFrame.health; m.session.bleeding = s.sessionFrame.bleeding;
  m.session.worldMinutes = s.sessionFrame.worldMinutes;
  if (m.session.raid) m.session.raid.elapsed = s.sessionFrame.elapsed;
  Object.assign(m.runtime, s.runtime);
  Object.assign(m.switches.state, s.switches);
  m.refreshMapSwitches?.();
  for (const key of ['combat', 'aim', 'vitals', 'grenades', 'box', 'shield'])
    Object.assign(key === 'combat' ? c : c[key], s[key]);
  for (const r of s.resources) {
    let obj = c.eventObjects.get(r.id);
    if (!obj) c.eventObjects.set(r.id, obj = (r.worldIndex >= 0 ? m.query.records[r.worldIndex]
      : r.dynamicIndex >= 0 ? m.query.dynamic[r.dynamicIndex] : { magHome: new Vec3() }));
    else if (changed && !changed(r)) continue;
    Object.assign(obj, r);
  }
  for (const r of s.resources) if (r.runtimeId) c.eventObjects.get(r.id).runtime = c.eventObjects.get(r.runtimeId);
  c.weapons.clear(); for (const [id, resource] of s.weapons) c.weapons.set(id, c.eventObjects.get(resource));
  c.active = c.eventObjects.get(s.combat.activeId) || null;
  c.offhand = c.eventObjects.get(s.combat.offhandId) || null;
  for (const r of s.enemyWeapons) if (!c.enemyFire.byId.has(r.id)) {
    const record = { enemy: m.ai.actorsById.get(r.id), runtime: c.eventObjects.get(r.runtime), visual: {} };
    c.enemyFire.records.push(record); c.enemyFire.byId.set(r.id, record);
  }
  if (m.mission) Object.assign(m.mission, s.mission);
  if (session && m.inventory) m.session.notifyChange();
  m.query.staticRevision = s.world.staticRevision;
  if (s.world.surfaceStates) s.world.surfaceStates.forEach((state, i) => {
    if (state === 2 && m.query.surfaces[i]?.enabled) m.query.surfaces[i].enabled = () => true;
  });
  for (const state of s.world.doors) {
    if (changed && !changed(state)) continue;
    const door = m.query.doors.find(d => d.id === state.id);
    if (!door) continue;
    Object.assign(door.record, state.record);
    for (const key in state) if (key !== 'record') door[key] = state[key];
    m.query.poseLeaf(door, door.progress, door.swing ?? 1);
    m.query.movingRevision++; // a leaf that walking asks of (the co-op client's physics world)
  }
  s.world.vehicles.forEach((state, i) => {
    if (changed && !changed(state)) return;
    Object.assign(m.query.vehicles[i], state);
    m.query.poseVehicle(m.query.vehicles[i]);
  });
}
