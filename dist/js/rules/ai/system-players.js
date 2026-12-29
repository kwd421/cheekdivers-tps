import { viewportBounds } from "../../engine/lib/geometry/viewport.js";
import { groundDistance, shapeOverlaps, sphereDistance } from "../../engine/areas.js";
import { meleeTargetPosition, withinMeleeReach } from "../simulation/enemy-melee.js";
import { rangedReach } from "./tactics.js";
import { emitView } from "../simulation/view-events.js";
import { showsEnemy, wholeSight } from "../game/player-vision-rules.js";
import { CALLS } from "../../content/calls.js";

// Measure from the friendly end of the engagement. The targeted player
// is always there, even when a distant attacker opens fire.
export function markBattle(ai, at) {
  if (!ai.battleRange) return;
  for (const player of ai.players) {
    if (player.inBattle || player.dead || player.extracted) continue;
    if (groundDistance(player.position, at) <= ai.battleRange) player.inBattle = true;
  }
}

// The raid has already reserved these bodies. Expose the same root and
// damageBody as a driver, without adding equipment to the player roster.
export function equipmentTargets(world) {
  const slots = [];
  const add = (damageBody, vehicle = null) => slots.push({
    damageBody, position: { x: 0, y: 0, z: 0 }, equipmentAim: { x: 0, y: 0, z: 0 },
    get dead() {
      return damageBody.disabled || !(damageBody.hp > 0) ||
        (vehicle ? vehicle.stowed || vehicle.carried || vehicle.broken || vehicle.occupied : !damageBody.sentryOwner);
    },
  });
  for (const vehicle of world.vehicles ?? []) if (vehicle.deployCall && vehicle.collider) add(vehicle.collider, vehicle);
  for (const body of world.dynamic ?? []) if (body.breakable && CALLS[body.deployCall]?.cover?.sentry) add(body);
  return { slots, candidates: [] };
}

// One list for this AI step. An occupied vehicle is represented by its riders.
export function combatTargets(equipment, players) {
  if (!equipment) return players;
  const { candidates, slots } = equipment;
  candidates.length = 0;
  for (const player of players) candidates.push(player);
  for (const target of slots) {
    if (target.dead) continue;
    const { damageBody: body, position, equipmentAim: aim } = target;
    position.x = aim.x = body.x; position.z = aim.z = body.z;
    position.y = body.minY; aim.y = (body.minY + body.maxY) / 2;
    candidates.push(target);
  }
  return candidates;
}

function inAttackRange(enemy, player, sight) {
  const attack = enemy.rangeAttack, p = enemy.position, q = player.position;
  if (!attack) return enemy.profile.tactic === "charge" || enemy.weaponDry
    ? withinMeleeReach(p, meleeTargetPosition(p, q, player.damageBody)) : groundDistance(p, q) <= rangedReach(enemy);
  const kind = attack.spec.kind;
  if (kind !== "melee" && kind !== "keep" && attack.inReach(player, sight, enemy.focusPlayer === player && attack.preparing))
    return true;
  return attack.meleeArea && attack.inMelee(meleeTargetPosition(p, q, player.damageBody));
}

// Prefer a visible player in reach, then any visible target, then a player
// to watch. Distance breaks ties within each group, then input order.
export function targetPlayer(ai, enemy, players = combatTargets(ai.equipment, ai.activePlayers), dt = 0) {
  const selected = ai.selectPlayer?.(enemy, players);
  if (players.includes(selected)) return selected;
  if (!ai.equipment && enemy.profile.rangeOnlyAfterContact && enemy.state === "combat" && players.includes(enemy.combatPlayer))
    return enemy.combatPlayer;
  if (players.length <= 1 && !players[0]?.equipmentAim) return players[0];
  // Reconsider on the ordinary sight tick. Finish a committed shot or swing
  // on its original target instead of transferring its windup to another.
  if (ai.equipment && enemy.focusPlayer && players.includes(enemy.focusPlayer) &&
      (enemy.thinkDelay > dt || enemy.rangeAttack?.active || enemy.rangeAttack?.committed() || enemy.meleeWinding))
    return enemy.focusPlayer;
  const p = enemy.position;
  let target, distance = Infinity, priority = -1;
  for (const player of players) {
    const preferPlayer = ai.equipment && !player.equipmentAim;
    if (priority === 2 && !preferPlayer) continue;
    const score = sphereDistance(p, player.position);
    if (score >= distance && priority >= (preferPlayer ? 2 : 1)) continue;
    const inSight = (!player.box?.worn || enemy.boxSpotted === player.box.id) &&
      enemy.sightGeometry(player).inside && enemy.sightExposure(player, ai.sight) > 0;
    if (player.equipmentAim && !inSight) continue;
    const rank = !inSight ? 0 : preferPlayer && inAttackRange(enemy, player, ai.sight) ? 2 : 1;
    if (rank > priority || (rank === priority && score < distance)) {
      target = player; distance = score; priority = rank;
    }
  }
  return target;
}

// Each active player's screen this frame (engine viewportBounds: a test that is true
// for a point off it), null where the frame is unknown (a headless raid).
export function playerScreens(ai) {
  // A squad drop still has cameras. An empty list would wake the entire map.
  const active = ai.activePlayers;
  const players = active?.length ? active : ai.players, screens = ai.screens ?? [];
  const storage = ai.screenBounds ??= [];
  for (let i = 0; i < players.length; i++)
    screens[i] = viewportBounds(players[i].input?.frame, storage[i] ??= {});
  screens.length = players.length;
  return screens;
}
export function onScreen(screens, enemy) {
  if (!screens?.length) return true;
  const height = enemy.bodyProfile?.height ?? 1.91;
  return screens.some(offScreen => !offScreen || !offScreen(enemy.position, 0, height));
}

export function updatePlayerSight(ai) {
  if (!ai.playerViews || ai.playerViews.length === 1) return;
  for (const state of ai.playerViews) {
    const { player, vision } = state, p = player.position;
    const visible = state.visibleEnemies ||= new Set();
    visible.clear();
    if (player.extracted || (player.dead && !state.combat?.reinforcing)) continue;
    const eye = { x: p.x, y: p.y + (player.crouched ? 1.48 : 1.7), z: p.z };
    for (const enemy of ai.enemies) if (enemy.alive && !enemy.cloaked && vision.contains(enemy.position) && showsEnemy(ai.map, ai.sight, eye, enemy))
      visible.add(enemy.id);
  }
}

// An enemy about to fall while left out for being off camera (below): shown
// again as it was last judged, before its fall is signalled (a hidden body
// gets no ragdoll). No one hides or shows a fallen body after that but its
// own fade (view/game/graves.js), so the camera finds it lying there, and a
// faded one stays gone. Off the view it costs nothing: it is neither drawn
// nor posed (renderer.js hideOffViewActors, view/ai/on-camera.js).
export function discloseFall(enemy) {
  if (!enemy.disclosureOffscreen) return;
  enemy.disclosureOffscreen = false;
  emitView(enemy, "actor.visible", { visible: Number(enemy.visibleToPlayer) });
}

export function updateLocalPlayerSight(ai, dt) {
  const { player, playerVision, enemies, map } = ai;
  ai.perceptionClock -= dt;
  const disclosureDue = ai.perceptionClock <= 0;
  if (disclosureDue) ai.perceptionClock = 0.1;
  // Camera bounds affect local presentation alone. The margin covers a posed
  // body and its shadow, and an actor entering the bounds can show immediately.
  const slot = (ai.activePlayers ?? ai.players)?.indexOf(player) ?? -1;
  const outsideCamera = wholeSight(map) && (ai.screens?.[slot] ?? viewportBounds(player.input?.frame));
  if (disclosureDue || outsideCamera) {
    const p = player.position;
    const fallbackArea = !playerVision && { shape: "sphere", x: p.x, y: p.y, z: p.z, radius: 55 };
    const eye = !wholeSight(map) && { x: p.x, y: p.y + (player.crouched ? 1.48 : 1.7), z: p.z };
    for (const enemy of enemies) {
      if (!enemy.alive) {
        if (!disclosureDue) continue;
        // Let visible bodies finish their fall and fade before hiding them.
        enemy.visibleToPlayer = false;
        if (playerVision && !playerVision.contains(enemy.position)) emitView(enemy, "actor.visible", { visible: 0 });
        continue;
      }
      if (disclosureDue) {
        const inside = playerVision?.contains(enemy.position) ?? shapeOverlaps(fallbackArea, enemy.position);
        // A cloaked enemy (enemy-abilities.js cloak) is never shown.
        enemy.visibleToPlayer = inside && !enemy.cloaked && showsEnemy(map, ai.sight, eye, enemy);
      }
      if (outsideCamera && outsideCamera(enemy.position, 18, Math.max(4, enemy.bodyProfile?.height ?? 0))) {
        enemy.disclosureOffscreen = true;
        if (enemy.snapshotVisible !== false) emitView(enemy, "actor.visible", { visible: 0 });
        continue;
      }
      if (!disclosureDue && !enemy.disclosureOffscreen) continue;
      enemy.disclosureOffscreen = false;
      emitView(enemy, "actor.visible", { visible: Number(enemy.visibleToPlayer) });
    }
    if (disclosureDue) updatePlayerSight(ai);
  }
  for (const enemy of enemies) {
    if (enemy.alive && playerVision && !playerVision.contains(enemy.position)) {
      enemy.visibleToPlayer = false;
      if (!enemy.disclosureOffscreen) emitView(enemy, "actor.visible", { visible: 0 });
    }
    // Reacquired skins refresh their latest cached pose before the draw.
    if (!enemy.alive || !enemy.disclosureOffscreen) emitView(enemy, "actor.activate");
  }
}
