import { ROLL_RULES } from "../../rules/simulation/roll.js";
import { meleeStrike } from "../../rules/simulation/melee.js";
import { ANIMATION } from "../../rules/simulation/animation-signals.js";
import { capturePlayerInput, capturePlayerAim, finishPlayerInput } from "./player-input.js";
import { actorFrame, actorPosition, actorYaw } from "./actor-snapshot.js";
import { SWAY_KEYS } from "../../rules/simulation/actor-snapshot.js";
import { applyCombatEvent } from "../combat/view-events.js";
import { captureCombatInput } from "../combat/frame-input.js";
import { copyViewValues } from "../../rules/simulation/view-events.js";
import { playHapticEvent, playHeavyStep, syncHapticTriggers } from "./haptics.js";
import { profiler } from "../../engine/profiler/frame-profiler.js";
import { UpdateRate } from "../../engine/game/update-rate.js";
import { POSE_RATES } from "../../content/actors/pose-rate.js";
import { rulesOf } from "../../content/games/rules-of.js";
import { settings } from "../../rules/settings/settings.js";

export function drawRoll(actor, frame, e = frame) {
  const roll = actor.dodge.view;
  if (!roll) return;
  // The dodge's own rules (a game's: rules.dodge, the third-person dive).
  const rules = actor.dodge.state?.rules ?? ROLL_RULES, state = roll.eventState ||= { direction: {}, rules };
  state.elapsed = frame ? frame.phase * rules.duration : e.elapsed;
  state.direction.x = frame ? frame.direction.x : e.dx;
  state.direction.z = frame ? frame.direction.z : e.dz;
  roll.state = state;
  roll.toss = e.toss ?? (state.toss ||= { active: false });
  roll.gunPose = e.gunPose ?? null;
  roll.mount = e.mount ?? null;
  roll.pose();
}

const POSE_SCALARS = ["duck", "flinch", "stride", "locomotionWeight", ...SWAY_KEYS];
function playerActor(mode, id) {
  if (mode.players) for (let i = 0; i < mode.players.length; i++)
    if (mode.players[i].eventActor === id) return mode.players[i];
  return id === "player" ? mode.player : null;
}

// One ordered consumer per live frame. The rule iterator yields at existing
// presentation boundaries; its event list is cleared only when the frame ends.
// This same-thread bridge can be replaced by worker batches without changing
// producers or the plain-data event format.
const DELIVERY = "시뮬레이션 › 뷰 사건 배달", INPUT = "시뮬레이션 › 입력 담기";
export function drainViewFrame(mode, steps) {
  const events = mode.events;
  let cursor = 0, profileMark = 0;
  // Profiling: each event type's view work is a section (profiler lane
  // marker too), the rules' time up to each boundary is that boundary's.
  const profiling = Boolean(profiler.current);
  // Light (the hitch record's profiler, always on): view events are counted
  // per run of one type, not timed; their time stays in the rule region
  // they are delivered in (regions split at named boundaries only).
  const light = profiling && !profiler.enabled;
  const consume = light ? () => {
    let type = null, run = 0;
    try {
      while (cursor < events.records.length) {
        const record = events.records[cursor++];
        if (record.type !== type) {
          if (run) profiler.countEvents(type, run);
          type = record.type; run = 0;
        }
        run++;
        applyViewEvent(mode, record);
      }
    } finally {
      if (run) profiler.countEvents(type, run);
    }
  } : profiling ? () => {
    // The delivery's own time (the loop, the profiler's marks) is its own
    // section, not the simulation's.
    profiler.enter(DELIVERY);
    try {
      while (cursor < events.records.length) {
        const record = events.records[cursor++];
        profiler.mark(record.type);
        profiler.enter(viewEventLabel(record.type));
        try { applyViewEvent(mode, record); } finally { profiler.exit(); }
      }
    } finally { profiler.exit(); }
  } : () => {
    while (cursor < events.records.length) applyViewEvent(mode, events.records[cursor++]);
  };
  let ruleMark = 0, region = FIRST_RULE_REGION;
  try {
    profiler.enter(INPUT);
    if (steps && mode.commands && !mode.replayInput) capturePlayerInput(mode);
    profiler.exit();
    consume(); // setup / input handlers since the previous frame
    profiler.enter(INPUT);
    if (mode.combat && !mode.replayInput) captureCombatInput(mode.combat);
    profiler.exit();
    if (profiling) { ruleMark = performance.now(); profiler.beginSpan(); }
    if (steps) for (const boundary of steps) {
      const spans = profiling && (!light || typeof boundary === "string");
      if (spans) {
        const now = performance.now();
        profiler.addSpan(region, now - ruleMark);
        if (typeof boundary === "string") region = ruleRegion(boundary);
        // Light: the region starts here, its events and input with it.
        if (light) { ruleMark = now; profiler.beginSpan(); }
      }
      consume();
      if (boundary === "aim-state" && mode.combat && !mode.replayInput) {
        captureCombatInput(mode.combat);
        mode.commands[mode.localPlayerIndex].uiBlocked = mode.aimFollowCamera.uiBlocked;
      }
      if (boundary === "aim-input") {
        if (mode.commands && !mode.replayInput) capturePlayerAim(mode);
      } else if (mode.runtime?.frameProfile && boundary?.startsWith("profile-")) {
        const now = performance.now(), profile = mode.runtime.frameProfile;
        if (boundary === "profile-vision") profile.vision = now - profileMark;
        else if (boundary === "profile-ai") profile.ai = now - profileMark;
        else if (boundary === "profile-combat") profile.combat = now - profileMark;
        profileMark = now;
      }
      if (spans && !light) { ruleMark = performance.now(); profiler.beginSpan(); }
    }
    consume();
  } finally {
    if (steps && mode.commands && !mode.replayInput) finishPlayerInput(mode);
    syncHapticTriggers(mode);
    events.clear();
  }
}

// The rules' regions: every named boundary the rule iterator yields starts
// one (unnamed yields keep it), so a new boundary shows up by itself. These
// are only display names; any other boundary is shown as itself.
const FIRST_RULE_REGION = "규칙: 입력·이동";
const RULE_REGION_NAMES = { "profile-start": "시야", "profile-vision": "AI", "profile-ai": "전투",
  "profile-combat": "카메라·마무리", "aim-state": "조준 상태", "aim-input": "조준 입력", "combat-input": "전투 입력" };
const regions = new Map();
function ruleRegion(boundary) {
  let label = regions.get(boundary);
  if (!label) regions.set(boundary, label = "규칙: " + (RULE_REGION_NAMES[boundary] ?? boundary));
  return label;
}
// Bodies through the engine's update-rate LOD (engine/game/update-rate.js):
// another actor's skeleton is posed at most this often per simulated second
// by its distance from the player; a change of pose or clip shows at once.
// The player's every frame.
// Rows: content/actors/pose-rate.js (graphics.animationLod picks "far").
const POSE_RATE = new UpdateRate(POSE_RATES.shipped);
export function poseDue(mode, view, e, actor, time = mode.elapsed) {
  if (typeof time !== "number" || !mode.player?.snapshot || !actor.snapshot) return true;
  const player = actorPosition(mode.player), at = actorPosition(actor);
  const dx = at.x - player.x, dz = at.z - player.z;
  POSE_RATE.rows = settings.graphics.animationLod ? POSE_RATES.far : POSE_RATES[rulesOf(mode.map).poseRates] ?? POSE_RATES.shipped;
  return POSE_RATE.due(view.poseRate ||= {}, dx * dx + dz * dz, time, e.name, e.motion?.clip);
}
const labels = new Map();
function viewEventLabel(type) {
  let label = labels.get(type);
  if (!label) labels.set(type, label = "뷰: " + type);
  return label;
}

export function applyViewEvent(mode, record) {
  // Resolve the owner before local gun haptics and head-relative audio.
  if (record.type === "audio.play" && record.actor !== "ai" && record.actor !== mode.player?.eventActor) {
    const { name, args } = record.values;
    if (name === "roll") return mode.ai.audioView.roll(args[0], args[1]);
    if (name === "weapon") {
      const shooter = playerActor(mode, record.actor);
      if (shooter) mode.ai.audioView.weapon(...args, actorPosition(shooter));
      return;
    }
  }
  playHapticEvent(mode, record);
  // A firing hold is present only for the local shooter's gun.
  if (mode.thirdPerson && record.type === "weapon.fire" && record.actor === "combat" && record.values.b)
    mode.combat.view.shotKick(performance.now() / 1000, mode.combat.eventObjects?.get(record.values.a)?.instance?.kind);
  if (mode.thirdPerson && record.type === "grenade.explode") {
    mode.combat.view.blastKick(record.values.a, record.values.c, actorPosition(mode.player));
  }
  if (record.actor === "combat" && applyCombatEvent(mode.combat, record)) return;
  const e = record.values, ai = mode.ai;
  if (record.type === "audio.vehicle" || record.type === "audio.vehicleEngine") {
    const vehicles = ai.audioVehicles ||= new Map();
    if (!vehicles.has(e.vehicle)) {
      const vehicle = { spec: {} };
      copyViewValues(vehicle.spec, e.spec);
      vehicles.set(e.vehicle, vehicle);
    }
    const detail = ai.audioVehicleDetail ||= {};
    for (const key in detail) if (!Object.hasOwn(e, key)) delete detail[key];
    Object.assign(detail, e);
    detail.vehicle = vehicles.get(e.vehicle);
    // Mix for this screen, including passengers. Other cars stay in the world.
    const car = mode.query?.vehicles[e.vehicle];
    if (car && mode.player?.vehicle === car) detail.at = null;
    detail.scrub = mode.tyreMarks?.scrub.get(car) ?? 0;
    if (record.type === "audio.vehicle") ai.audioView.vehicle(e.name, detail);
    else ai.audioView.vehicleEngine(detail);
    return;
  }
  if (record.type === "audio.play") { ai.audioView[e.name](...e.args); return; }
  if (record.type === "ai.soundStep") { ai.soundRings?.step(e.radius); return; }
  if (record.type === "game.say") {
    const { at, text, duration, actor: id } = record.values;
    const actor = id && (playerActor(mode, id) || ai.actorsById.get(id));
    mode.bubbles.say(actor || at, text, duration ?? 3, actor ? actorPosition : null); return;
  }
  if (record.type === "game.feedback") { mode.runtimeView.feedback?.(); return; }
  if (record.actor === "game") return applyGameViewEvent(mode, record.type, e);
  const actor = playerActor(mode, record.actor) || ai?.actorsById.get(record.actor);
  const view = actor?.view;
  switch (record.type) {
    case "actor.register": view.register(actor); break;
    case "actor.position": view?.mirror?.(actor.snapshot ? actorPosition(actor) : e); break;
    case "actor.yaw": view?.mirrorYaw?.(actor.snapshot ? actorYaw(actor) : e.yaw, false); break;
    case "melee.strike":
      if (actor?.partyStrike) actor.partyContact = e.contact;
      break;
    case "actor.animation": {
      // Only replicas need to reconstruct a player's upper clip. The host
      // already sends the local pose to its own view as actor.pose.
      if (actor && e.signal === ANIMATION.melee && e.kind) {
        actor.partyStrike = meleeStrike(e.kind);
        actor.partyStrikeTime = 0;
        actor.partyContact = false;
        break;
      }
      if (e.roll !== undefined && actor?.root)
        actor.root.rotation.z = actor.snapshot ? actorFrame(actor).transform.rotation.z : e.roll;
      if (e.animated !== false) actor?.model?.animate?.(e.signal, e.lead, e);
      break;
    }
    case "actor.pose": {
      if (!view?.pose) break;
      const own = mode.players?.includes(actor) || actor === mode.player;
      if (!own && !poseDue(mode, view, e, actor)) break;
      // Models retain the last input for cues, weapon changes and reactivation.
      // Give each view its own reusable copy, never a next-frame pool slot.
      const motion = view.eventPose ||= {};
      copyViewValues(motion, e.motion);
      const frame = actor.snapshot ? actorFrame(actor) : view.eventFrame ||= {};
      if (!actor.snapshot) {
        copyViewValues(frame, e.motion);
        frame.name = e.name; frame.phase = e.phase;
      }
      for (const key of POSE_SCALARS)
        if (key in motion) motion[key] = frame[key];
      if (motion.direction) { motion.direction.x = frame.direction.x; motion.direction.z = frame.direction.z; }
      if (own) view.pose(frame.name, frame.phase, motion);
      else view.pose(actor, frame.name, frame.phase, motion);
      break;
    }
    case "actor.lie": view?.lie?.(actor); break;
    case "actor.dps": view?.dps?.(actor, e); break;
    case "actor.roll": drawRoll(actor, actor.snapshot ? actorFrame(actor) : null, e); break;
    case "actor.rollCancel": actor.dodge.view?.cancel(); break;
    case "actor.visible": ai.view.visible(actor, Boolean(e.visible)); break;
    case "actor.activate": ai.view.activate(actor); break;
    case "actor.dispose":
      if (actor && ai.view?.remove) ai.view.remove(ai, actor);
      else view?.dispose(actor);
      ai.actorsById.delete(record.actor);
      break;
    case "ai.sound": {
      const event = ai.hearingEvent;
      Object.assign(event, e);
      event.source = playerActor(mode, e.source) || ai.actorsById.get(e.source) || null;
      ai.hearing.onSound(event); ai.soundRings?.onSound(event); break;
    }
    case "ai.hearingUpdate": ai.hearing.update(e.dt); ai.soundRings?.update(e.dt); ai.hums?.update(e.dt, ai.enemies); break;
    case "ai.hearingStep": {
      const enemy = ai.actorsById.get(e.enemy);
      const strength = ai.hearing.footstep(enemy, e.distance);
      playHeavyStep(mode, enemy, strength);
      break;
    }
    case "ai.add": ai.view.add(ai, ai.actorsById.get(e.enemy)); break;
    case "ai.grave": ai.view.grave(ai, ai.actorsById.get(e.enemy), e, Boolean(e.primed)); break;
    case "ai.gravesUpdate": ai.graves.update(e.dt); break;
    case "ai.pulses": ai.view.updatePulses(ai, e.dt); break;
    case "ai.whistle": ai.view.whistle(ai, e); break;
    case "ai.signalFlare": ai.view.signalFlare(ai, e); break;
    case "ai.cues": ai.view.updateCues(ai); break;
    case "mission.update":
      mode.mission.view.update(e.clock, Boolean(e.mapOpen), e);
      if (mode.combat.dead) mode.combat.hudView.updateStatus(mode.combat);
      break;
    case "mission.map": mode.mission.view.showMap(Boolean(e.open)); break;
    case "inventory.visuals": mode.inventory.view.updateVisuals(); break;
    case "inventory.drops": mode.inventory.view.syncDroppedVisuals(); break;
    default: throw new Error("Unknown view event: " + record.type);
  }
}

function applyGameViewEvent(mode, type, e) {
  const view = mode.runtimeView;
  switch (type) {
    case "game.track": view.track(e.a, e.b, e.c); break;
    case "game.updateRooms": view.updateRooms(); break;
    case "game.rotate": view.rotate(e.a); break;
    case "game.zoom": view.zoom(e.a); break;
    case "game.easeZoom": {
      const framing = e.b ? (mode.eventFraming ||= {}) : null;
      if (framing) copyViewValues(framing, e.b);
      view.easeZoom(e.a, framing);
      break;
    }
    case "game.updateCamera": view.updateCamera(); break;
    case "game.prompt": view.prompt(e.a); break;
    case "game.message": view.message(e.a); break;
    case "game.aim": view.aim(e.a); break;
    case "game.toggleHelp": view.toggleHelp(); break;
    case "game.destination": view.destination(e.a, e.b); break;
    case "game.updateButtons": view.updateButtons(); break;
    case "game.interactions": {
      // Feedback keeps markers until its draw (and possibly the next frame).
      const values = mode.interactionValues ||= {};
      copyViewValues(values, e);
      if(mode.visibility) mode.visibility.interaction=values.marks?.[values.pick] ?? null;
      view.interactions(values);
      break;
    }
    case "game.setCursor": view.setCursor(e.a, e.b); break;
    case "game.vision": view.vision(e.a); break;
    case "game.vehicles": view.vehicles?.(e.a); break;
    case "game.followSun": view.followSun(); break;
    case "game.visibility": view.visibility(null, e.a); break;
    case "game.reveal": view.reveal(); break;
    case "game.status": view.status(e); break;
    case "game.jump": view.jump?.(e.a, e.b, e.c); break;
    case "game.passage": view.passage?.(e.a); break;
    case "game.hide": mode.player.view?.hide(e.a); break;
    default: throw new Error("Unknown game view event: " + type);
  }
}
