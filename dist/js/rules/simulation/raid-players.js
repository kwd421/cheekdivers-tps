import { AreaSystem } from "../../engine/areas.js";
import { GameSession } from "../inventory/session.js";
import { RoomVisibility } from "./room-visibility.js";
import { PlayerVisionRules } from "./player-vision.js";
import { TraversalRuntime } from "../game/traversal-runtime.js";
import { rulesOf } from "../../content/games/rules-of.js";

export function raidPlayer(mode, player, input, session, index) {
  const { map, query, events } = mode;
  const areas = new AreaSystem();
  const visibility = new RoomVisibility(query.roomData, query);
  visibility.updateRooms(player.position);
  const vision = new PlayerVisionRules(map, player, session, visibility);
  const runtime = index === 0 && mode.runtime ? mode.runtime : new TraversalRuntime({
    events, frameInput: { movement: { yaw: 0 }, near: vision.near },
  });
  if (mode.players.length > 1) Object.defineProperty(player, "extracted", {
    get: () => !session.raid && !player.dead,
  });
  Object.assign(runtime, { players: mode.players, playerIndex: index, map, query, input,
    visibility, vision, eventActor: index ? `game:${index}` : "game" });
  return { index, player, input, session, areas, visibility, vision, runtime };
}

// A short scoreboard, sampled only on a departure. Keep each player's
// terminal result separate from the shared works and reinforcement pool.
export function sortieReport(roster) {
  const works = roster[0].mission?.works;
  if (!works?.length) return;
  return {
    seconds: Math.floor(Math.max(...roster.map(s => s.mission.clock))),
    objectives: works.map(w => ({ id: w.id, done: w.finish >= w.finishSeconds })),
    members: roster.map(s => ({
      result: s.result ?? (s.disconnected ? "left" : "field"),
      count: s.combat.takedowns ?? 0,
      ...(s.player?.launchSeat != null && { seat: s.player.launchSeat }),
    })),
  };
}

export function playerSession(map, provided, shared, index) {
  const session = provided ?? new GameSession();
  if (!session.raid) session.startRaid(map.id);
  if (rulesOf(map).fixedHour !== undefined) session.raid.fixedHour = rulesOf(map).fixedHour;
  if (!shared) return session;
  const raid = session.raid;
  for (const key of ["containers", "dropRevision", "nextDropId", "exitStates", "transmitted", "firstFinds", "initialized"])
    Object.defineProperty(raid, key, { enumerable: true, configurable: true,
      get: () => shared[key], set: value => { shared[key] = value; } });
  session.worldMinutes = shared.worldMinutes;
  return session;
}

function* until(iterator, stage, state) {
  for (let next = iterator.next(); !next.done && next.value !== stage; next = iterator.next()) {
    if (state.index === 0) yield next.value;
  }
}

export function* stepRaid(mode, dt, options = {}) {
  const states = mode.playerStates;
  const running = !options.preparing && !options.paused;
  if (running && mode.deliveries?.deploying) mode.deliveries.deploy(states);
  const standing = states.find(state => state.runtime.canAct);
  let returning;
  if (running && !standing && mode.deliveries?.reinforceKind) {
    const drops = mode.deliveries;
    // Boarding the shuttle is not a wipe. A pod already in flight still
    // keeps the world running, even when it used the last ticket.
    if (drops.waiting.length && !states.some(s => s.player.extracted && !s.disconnected)) drops.reinforce();
    returning = states.find(s => s.session.raid && s.combat.reinforcing?.cast);
    if (!returning) while (drops.waiting.length) drops.waiting.shift().finishFall();
  }
  const clock = (standing || returning)?.session;
  if (running && clock) {
    clock.advanceClock(dt);
    for (const state of states) if (state.session !== clock && (state.runtime.canAct || state.combat.reinforcing))
      state.session.worldMinutes = clock.worldMinutes;
  }
  // Preserve same-thread presentation boundaries for the local view. World
  // phases run only after every player's corresponding input phase. A solo
  // rider has no active runtime, so use the same world phases as a squad.
  if (!clock || (states.length === 1 && standing)) {
    for (const state of states) yield* state.runtime.update(dt, options);
    return;
  }
  const steps = states.map(state => state.runtime.update(dt, {
    ...options, performanceRoute: state.index ? null : options.performanceRoute,
    frameProfile: state.index ? null : options.frameProfile, coordinated: true,
  }));
  const phase = function* (stage) {
    for (let i = 0; i < states.length; i++) yield* until(steps[i], stage, states[i]);
  };
  yield* phase("world-vehicles");
  const active = states.filter(state => state.runtime.canAct);
  if (running && (active.length || returning)) {
    states[0].runtime.tickVehicles(dt);
    yield;
    yield* phase("world-doors");
    mode.query.updateDoors(dt);
    yield* phase("world-ai");
    const exits = active.map(state => state.mission.defendedExit).filter(Boolean);
    yield* mode.ai.update(dt, states[0].runtime.moved, exits);
    yield "profile-ai";
    yield* phase("world-lifecycle");
    mode.combat.cover.update(dt);
    mode.combat.enemyFire.update(dt);
    // Shared status effects (poison, burn, slow) run once for every player, as solo does.
    mode.combat.status.update(dt);
    mode.lifecycle.tick(dt);
    yield "profile-combat";
  }
  yield* phase(null);
}
