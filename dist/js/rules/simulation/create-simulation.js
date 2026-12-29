import { attachVehicles } from "../game/vehicle-body.js";
import { PlayerInput } from "./player-input.js";
import { ActorSnapshot } from "./actor-snapshot.js";
import { ViewEvents } from "./view-events.js";
import { createContext, navigationNow } from "./context.js";
import { simulationZone } from "./zone.js";
import { loadWorld } from "./world-load.js";
import { WORLD_RECIPES } from "../../content/maps/world-recipes.js";
import { PlayerController } from "../actors/player-controller.js";
import { AISystem } from "../ai/system.js";
import { updatePlayerSight } from "../ai/system-players.js";
import { showsEnemy } from "../game/player-vision-rules.js";
import { CombatSystem } from "../combat/combat-system.js";
import { MissionArea } from "../combat/mission-area.js";
import { SupportCalls } from "../combat/support-calls.js";
import { SupportDeliveries } from "../combat/support-deliveries.js";
import { reserveSupportCover, reserveCallVehicles } from "../combat/support-cover.js";
import { RaidInventory } from "../inventory/raid-inventory.js";
import { GameSession } from "../inventory/session.js";
import { MissionRuntime } from "../campaign/mission-runtime.js";
import { MapLessons } from "../game/map-lessons.js";
import { Lifecycle } from "../../engine/lifecycle.js";
import { AreaSystem, shapeOverlaps } from "../../engine/areas.js";
import { Triggers } from "../../engine/collision.js";
import { MapSwitches } from "../game/map-switches.js";
import { RaidPhysics } from "../game/raid-physics.js";
import { raidPlayer, playerSession, stepRaid, sortieReport } from "./raid-players.js";
import { applyWorkerCommands } from "./worker-commands.js";
import { restorePlayerInput } from "./worker-protocol.js";
import { rulesOf } from "../../content/games/rules-of.js";

// Try the flanks first, then the rear. Preserve the first player's authored
// position and never displace a deliberate player spawn or a retry.
function partyStart(mode, index, spacing) {
  const p = mode.player.position, yaw = mode.map.spawn.rotation ?? 0;
  const area = { shape: "round", radius: spacing * .74 };
  for (const offset of [2, -2, -3, 3, 4, 1, -1, 0]) {
    const angle = yaw + offset * Math.PI / 4;
    const reach = Math.abs(offset) === 3 ? spacing * Math.SQRT2 : spacing;
    const x = p.x + Math.sin(angle) * reach, z = p.z + Math.cos(angle) * reach;
    if (!mode.query.canStand(x, z, .46)) continue;
    area.x = x; area.z = z;
    if (mode.players.some((other, i) => i < index && shapeOverlaps(area, other.position))) continue;
    return { x, z };
  }
  return null;
}

// One frame's steps. A generator function written inside mode.steps was a new
// function every frame, each with its own prototype object and map (V8 log
// 2026-11-23: an InitialMap and two prototype map changes per frame).
function* frameSteps(mode, dt, options, pendingActions) {
  if (!options?.paused && !options?.preparing && pendingActions.length)
    applyWorkerCommands(mode, pendingActions.splice(0));
  yield* stepRaid(mode, dt, options);
}

// Runs each step inside the simulation's context (its random sequence).
class ContextSteps {
  constructor(context, iterator) { this.context = context; this.iterator = iterator; }
  [Symbol.iterator]() { return this; }
  next() { return this.context.run(this.iterator.next, this.iterator); }
}

// All simulation construction is synchronous; ready waits only for Jolt WASM.
// The optional setup callbacks attach presentation during the existing setup seams.
export function createSimulation({ map, world, seed = 1, players = [{}], session, setup = {}, target = null, onExit = () => {} }) {
  const context = createContext(seed);
  if (!players.length) throw new Error("A simulation needs at least one player");
  const provided = players.map((spec, index) => index === 0 ? session ?? spec.session : spec.session).filter(Boolean);
  if (new Set(provided).size !== provided.length) throw new Error("Players need separate sessions");
  if (provided.some(playerSession => playerSession.raid && playerSession.raid.mapId !== map.id))
    throw new Error("Player session belongs to another map");
  // A world built before a later setup step throws is torn down (the physics
  // heap is fixed: one lost world is ~11 MB of it).
  let physics = null;
  try { return context.run(() => {
    const query = world.header ? loadWorld(world, WORLD_RECIPES) : world;
    map = { ...map, height: map.height || query.space.height };
    reserveSupportCover(map, query);
    reserveCallVehicles(map, query);
    session ||= players[0].session ?? new GameSession();
    if (!session.raid) session.startRaid(map.id);
    if (session.raid && rulesOf(map).fixedHour !== undefined)
      session.raid.fixedHour = rulesOf(map).fixedHour;
    const events = target?.events || new ViewEvents(), snapshot = new ActorSnapshot();
    const mode = Object.assign(target || {}, { map, query, session, events, snapshot, context, localPlayerIndex: 0 });
    // One physics world for the raid: grenades bounce in it, sight/sound/bullet
    // rays and walking ask it. Walking asks it from the first placement on
    // (spawns, the navigation baked at load), so a raid moves the same
    // whatever else the load did first.
    physics = mode.physics = new RaidPhysics(map, query);
    mode.physics.whenReady((world) => {
      query.physics = mode.physics;
      attachVehicles(query.vehicles ?? [], world); // wheeled vehicles drive in it (rules/game/vehicle-body.js)
    });
    mode.initialSession = JSON.parse(JSON.stringify(session.snapshot()));
    context.reserveIds(mode.initialSession);
    for (const spec of players.slice(1)) if (spec.session) context.reserveIds(spec.session.snapshot());
    mode.commands = players.map((p, i) => {
      const input = p.input instanceof PlayerInput ? p.input : new PlayerInput(i);
      if (p.input && p.input !== input) restorePlayerInput(input, p.input);
      input.player = i;
      return input;
    });
    mode.players = players.map((p, i) => new PlayerController(map, query, mode.commands[i],
      setup.player?.(mode, i), navigationNow, events, i, p.body));
    mode.player = mode.players[0];
    snapshot.reset(mode.players, []);
    const shared = players.length > 1 ? { containers: session.raid.containers, exitStates: session.raid.exitStates,
      transmitted: session.raid.transmitted, firstFinds: session.raid.firstFinds,
      initialized: session.raid.initialized, worldMinutes: session.worldMinutes } : null;
    const sessions = shared ? players.map((spec, i) => playerSession(map, i ? spec.session : session, shared, i)) : [session];
    for (const [i, player] of mode.players.entries()) {
      const retry = sessions[i].raid?.retry;
      const gap = rulesOf(map).partySpacing;
      const spawn = players[i].spawn ?? (retry && map.retrySpawns?.length
        ? map.retrySpawns[(retry - 1) % map.retrySpawns.length] : i && gap ? partyStart(mode, i, gap) : null);
      if (!spawn) continue;
      const at = query.findStandable(spawn.x, spawn.z, .46);
      player.place(at.x, at.y, at.z);
    }
    setup.playerReady?.(mode);
    const roster = mode.playerStates = players.map((_, i) => raidPlayer(mode, mode.players[i], mode.commands[i], sessions[i], i));
    const local = roster[0];
    mode.runtime = local.runtime;
    mode.roomVisibility = local.visibility;
    mode.visionRules = local.vision;
    mode.ai = new AISystem(map, query, mode.players, session, setup.ai?.(mode), { worldVisibility: mode.roomVisibility });
    mode.ai.physics = mode.physics;
    mode.physics.whenReady(() => { mode.ai.sight.physics = mode.physics; });
    mode.ai.playerVision = mode.visionRules;
    mode.ai.playerViews = roster;
    snapshot.reset(mode.players, mode.ai.enemies);
    mode.ai.onSpawn(() => snapshot.reset(mode.players, mode.ai.enemies));
    for (const enemy of mode.ai.enemies) enemy.visibleToPlayer = enemy.alive &&
      mode.visionRules.contains(enemy.position) && showsEnemy(map, mode.ai.sight, { x: mode.player.position.x, y: mode.player.position.y + 1.7, z: mode.player.position.z }, enemy);
    updatePlayerSight(mode.ai);
    setup.actors?.(mode);
    mode.toast = text => mode.runtime.toast(text);
    mode.lifecycle = new Lifecycle();
    mode.lifecycle.add(mode.physics, { order: -2, name: "물리" });
    if (rulesOf(map).supportCalls?.length || rulesOf(map).supplySites?.length) {
      mode.deliveries = new SupportDeliveries(map, query, roster.length);
      mode.lifecycle.add(mode.deliveries);
    }
    // Engine areas (Godot Area3D): tested once a frame, before the rules that answer them.
    mode.areas = new AreaSystem();
    const feet = new WeakMap(), body = player => feet.get(player) ??
      feet.set(player, { get position() { return player.position; }, radius: 0, height: 0 }).get(player);
    const vehicleTriggers = new Triggers();
    mode.areaBody = body;
    mode.lifecycle.add({ update: () => mode.areas.update({ player: mode.players.map(body) }) }, { order: -1, name: "영역" });
    const team = shared && rulesOf(map).extraction?.shared ? [] : null;
    for (const state of roster) {
      const { player, input, session, runtime, index } = state;
      const exit = state.finishRaid = () => {
        if (!state.disconnected) state.result = session.history.at(-1)?.type;
        onExit(index, session, sortieReport(roster));
      };
      state.combat = new CombatSystem(player, mode.ai, input, session,
        index === 0 ? setup.combat?.(mode) : undefined, exit, mode.combat, index);
      if (index === 0) mode.combat = state.combat;
      Object.assign(runtime, { ai: mode.ai, combat: state.combat, lifecycle: mode.lifecycle, snapshot, vehicleTriggers });
      mode.lifecycle.add({ update: () => state.areas.update({ player: [body(player)] }) }, { order: -1, name: "영역" });
      mode.lifecycle.add(state.combat.grenades);
      if (rulesOf(map).missionArea) mode.lifecycle.add(new MissionArea(state.combat, rulesOf(map).missionArea));
      const support = new SupportCalls(state.combat, input, index === 0 ? setup.support?.(mode) : undefined, mode.deliveries);
      mode.lifecycle.add(support);
      const zone = simulationZone(mode, state);
      state.combat.toast = zone.toast;
      state.inventory = new RaidInventory(zone, session, index === 0 ? setup.inventory?.(mode) : null);
      state.mission = new MissionRuntime(zone, session, exit, index === 0 ? setup.mission?.(mode) : null, team);
      Object.assign(runtime, { inventory: state.inventory, mission: state.mission });
      support.commandInReach = () => state.mission.extractionCommand?.();
    }
    mode.inventory = local.inventory;
    mode.mission = local.mission;
    mode.switches = new MapSwitches(mode, map.switches);
    setup.combatReady?.(mode);
    setup.lifecycle?.(mode);
    mode.lessons = setup.lessons?.(mode) || new MapLessons(mode, (at, text, duration, actor = null) =>
      events.emit("game.say", "game", { at: typeof at === "function" ? at() : at, text, duration, actor }));
    mode.lifecycle.add(mode.lessons);
    for (const state of roster) state.runtime.say = state.combat.say = (...args) => mode.lessons.say(...args);
    mode.ready = Promise.all(roster.map(state => state.combat.grenades.prepared));
    const pendingActions = [];
    mode.sendRuleCommand = (path, ...args) => pendingActions.push({ path, args });
    mode.steps = (dt, options) => new ContextSteps(context, frameSteps(mode, dt, options, pendingActions));
    mode.step = (dt, commands = mode.commands, actions = [], beforeStep) => {
      events.clear();
      mode.commands.forEach((out, i) => {
        if (commands[i] && commands[i] !== out) restorePlayerInput(out, commands[i]);
      });
      context.run(() => {
        beforeStep?.(mode);
        applyWorkerCommands(mode, actions);
      });
      for (const _boundary of mode.steps(dt)) { /* Advance through presentation boundaries. */ }
      snapshot.fill();
      return { snapshot, events: events.records };
    };
    if (!target) mode.dispose = () => {
      mode.lifecycle.dispose();
      for (const state of roster) {
        state.combat.dispose(); state.inventory.dispose(); state.mission.dispose(); state.player.dispose();
      }
      mode.ai.dispose();
    };
    return mode;
  }); } catch (error) { physics?.onDestroy(); throw error; }
}
