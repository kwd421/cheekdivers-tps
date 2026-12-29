import { groundDistance } from "../../engine/areas.js";

// Duckov AICharacterController.Update with CharacterSpawnerGroup: a follower
// with no target takes its leader's, and a leader with none takes a
// follower's, so a whole group learns of the player through its leader.
// Ours: only a group with a named member (a boss) has a leader, that member;
// other groups share nothing and rely on the alarm (Duckov: hasLeader per
// group, the first spawned leads). A game whose squads fight together
// (enemyRules.squads.leader false: content/games/shoulder-enemies.js) needs no
// leader. Its whole post or travelling party makes one decision (Mob below).
// Duckov shares the target itself, so the taker follows where it is: while the
// giver sees the player, a taker that does not keeps getting its point. A
// shared target lasts no longer than the giver's, so two members cannot keep
// each other's memory alive.
function share(from, to) {
  if (to.profile.requireVisualContact || !from.threat.combatCertain || to.canSee ||
      (to.threat.combatCertain && !from.canSee)) return;
  const point = from.combatTarget;
  if (!point) return;
  to.noticeThreat(point, "shared", false);
  // Each enemy keeps its own clock.
  to.threat.combatUntil = Math.min(to.threat.combatUntil,
    to.clock + from.threat.combatUntil - from.clock);
}

const freshSighting = enemy => enemy.canSee && !enemy.forced && !enemy.frozen && !enemy.remoteClock &&
  enemy.lastSeenTime === enemy.clock && enemy.threat.combatCertain;

const active = enemy => enemy.alive && !enemy.profile.inert;
const available = enemy => active(enemy) && !enemy.forced && !enemy.frozen;
const copyPoint = ({ x, y, z }) => ({ x, y, z });

// A mob holds an order, never a live target. Its members keep their own
// lanes, navigation, sight, weapon checks and clocks. The destination is
// shared once per fresh observation, never refreshed by a member's memory.
class Mob {
  constructor() {
    this.members = new Set();
    this.sound = null;
    this.soundId = 0;
    this.caller = null;
    this.request = null;
    this.attempted = false;
    this.rally = false;
  }
  hear({ event, position }) {
    // Neighbours of a hit investigate for themselves (damage-notice.js).
    // Do not relay it across posts, or replay it from a slower listener.
    if (event.id <= this.soundId || event.kind === "allyHit" || event.kind === "casualty" ||
        event.kind === "impact" || event.kind === "alarm") return;
    this.soundId = event.id;
    this.sound = position;
  }
  investigate(point) {
    for (const member of this.members) {
      if (!active(member) || member.state === "combat" || member.canSee) continue;
      const entering = member.state !== "investigate";
      member.suspiciousPoint = copyPoint(point);
      if (!entering) continue;
      member.transition("investigate", "group-sound");
      member.lookAtSound = member.suspiciousPoint;
      member.thinkDelay = member.remoteDelay = 0;
    }
  }
  attacked(victim, from, casualty, waves, impact) {
    this.sound = null;
    if (!from) return this.investigate(victim.position);
    this.rally = true;
    // A single splash can hit the witness before its first update.
    if (this.caller && !available(this.caller)) this.endCall(this.caller);
    let nearest = null, best = Infinity;
    for (const member of this.members) {
      if (!active(member)) continue;
      if (member !== victim) {
        if (casualty) member.seenCasualties.add(victim.id);
        member.noticeThreat(from, "reported", false);
      }
      // All lanes learn the bearing. Only a witness at the hit can raise
      // the flare, with the same range limit as a visual call.
      if (this.attempted || this.caller || !available(member) || !waves?.canSignal(member, from)) continue;
      const p = member.position, distance = groundDistance(p, impact);
      if (distance >= best || distance > (member.profile.abilities.find(a => a.reinforcement).range ?? Infinity)) continue;
      if (member !== victim && !waves.ai.sight.clear({ x: p.x, y: p.y + 1.55, z: p.z }, impact)) continue;
      nearest = member;
      best = distance;
    }
    if (nearest) {
      this.caller = nearest;
      this.request = copyPoint(from);
    }
  }
  // A hit may nominate a witness. Interrupting the windup spends the attempt.
  beginCall(member) {
    if ((this.caller && this.caller !== member) || (this.attempted && !this.request)) return false;
    this.caller = member;
    if (this.request) this.attempted = true;
    return true;
  }
  endCall(member) {
    if (this.caller !== member) return;
    this.caller = this.request = null;
  }
  decide() {
    if (this.caller && !available(this.caller)) this.endCall(this.caller);
    let observer, fighting = false, pursuit = 0;
    for (const member of this.members) {
      if (!active(member)) continue;
      if (member.state === "combat") fighting = true;
      if (this.rally && member.threat.combatCertain)
        pursuit = Math.max(pursuit, member.threat.combatUntil - member.clock);
      if (!freshSighting(member)) continue;
      observer = member;
      if (!observer.focusPlayer?.equipmentAim) break;
    }
    if (observer) {
      for (const member of this.members) if (active(member) && !member.canSee)
        member.noticeThreat(observer.lastSeen, "reported", false);
    } else if (pursuit > 0) {
      // Once per attack, let the forward elements search until the rear
      // guard can reach the reported point. No refresh while out of sight.
      for (const member of this.members) if (active(member)) member.threat.holdReport(pursuit);
    } else if (!fighting) {
      this.attempted = false;
      this.caller = this.request = null;
      if (this.sound) this.investigate(this.sound);
    }
    this.rally = false;
    this.sound = null;
  }
}

// Index membership once, including later crossings and drops. A site can
// link several marching groups with route.mob. An outdoor patrol uses its
// own group. No global group for routes without either key.
export function assembleMobs(ai) {
  const mobs = new Map();
  function join(enemy) {
    const key = enemy.route.mob ?? enemy.route.group;
    if (!key) return;
    if (!mobs.has(key)) mobs.set(key, new Mob());
    enemy.mob = mobs.get(key);
    enemy.mob.members.add(enemy);
  }
  for (const enemy of ai.enemies) join(enemy);
  ai.onSpawn(join);
  ai.onDespawn(enemy => {
    const mob = enemy.mob;
    if (!mob) return;
    mob.endCall(enemy);
    mob.members.delete(enemy);
    if (!mob.members.size) mobs.delete(enemy.route.mob ?? enemy.route.group);
    enemy.mob = null;
  });
  return mobs;
}

export function shareGroupTargets(enemies, mobs) {
  if (mobs) {
    for (const mob of mobs.values()) mob.decide();
    return;
  }
  const groups = new Map();
  for (const enemy of enemies) {
    const id = enemy.route.group;
    if (!id || !enemy.alive || enemy.profile.inert) continue;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(enemy);
  }
  for (const members of groups.values()) {
    const leader = members.find(enemy => enemy.profile.named);
    if (!leader || members.length < 2) continue;
    for (const member of members) {
      if (member === leader) continue;
      share(leader, member);
      share(member, leader);
    }
  }
}
