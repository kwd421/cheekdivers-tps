import { combatEvent } from "../simulation/combat-events.js";
import { applyPain } from "../simulation/player-stamina.js";
import { ARMOR_MODELS } from "../simulation/armor.js";
import { staggerOnHit } from "./hit-stagger.js";
import { partSpent } from "../simulation/part-health.js";
import { rulesOf } from "../../content/games/rules-of.js";
import { recordFallPush } from "../simulation/fall-push.js";
import { FALL_PUSH } from "../../content/combat/fall-push.js";
// One damage pipeline for every attack. A gun's pellet, a melee strike, a
// grenade blast and an enemy's melee all describe their hit the same way and
// go through apply() and resolve(); attacks differ only in how they pick
// targets and the raw amount.
//   hit = { target, raw, weakPoint, head, penetration, armorless, source, sourceId, from, normal,
//           speed, point, melee, strike, location, direction, armorPiercing, tier, stagger }
// tier: armour penetration on Helldivers 2's scale (0-11: a gun row's, a
// blast's, a call's; content/calls.js), for armour tiers (the "tier" armour
// model); HD1 flat armour ignores it. stagger: how hard it staggers an enemy
// (hit-stagger.js) and sways its body (hit-sway.js).
// weakPoint: on a hit volume marked as one; raw already counts it, here it is
// what the hit mark, number and sound show. head: on the head, weak or not:
// the helmet's armour takes it, not the vest's.
// melee (an enemy's strike) passes the Holtzman field.
// armorless (fire, damage over time) skips armour and roll invulnerability.
// strike (the player's melee: "fist" or the weapon kind) scales by the enemy's
// profile.strikeTaken[strike] (its "*": every other hit, a shot or a blast
// too; breaking a boss's breakable piece, cover.js, is "weakPoint") and may start one of its patterns;
// every hit on an enemy builds its poise (EnemyPatterns.struck,
// pattern-rhythm.js).
const taken = (table, strike) => table ? table[strike] ?? table["*"] ?? 1 : 1;
// target is the player or an enemy; from is where the attack came from (the
// player's damage-direction arrow); normal points from the target back
// toward the attack (the enemy's hurt notice).
function copyPoint(out, point) {
  if (!point) return point;
  out ??= {};
  out.x = point.x; out.y = point.y; out.z = point.z;
  return out;
}
export class DamagePipeline {
  constructor(combat, presentation = null) {
    this.combat = combat;
    const rules = rulesOf(combat.ai?.map);
    this.friendlyFire = !!rules.ballistics?.friendlyFire;
    this.armorRules = rules.armorRules;
    // The game's armour model (armor.js ARMOR_MODELS), none: Duckov's equipment.
    this.armorModel = ARMOR_MODELS[this.armorRules?.model] ?? null;
    this.through = { flat: 0, share: 1 };
    this.staggerRule = rules.hitStagger ?? null;
    this.presentation = presentation;
    this.hurt = {};
    this.notice = {};
    this.resolveOptions = {};
  }
  // Damage after armour. An enemy also records who hurt it and from where.
  apply(hit) {
    const targetCombat = hit.target.combat;
    if (targetCombat && targetCombat !== this.combat) return targetCombat.damage.apply(hit);
    const { player, vitals, ai } = this.combat, target = hit.target,
      penetration = hit.penetration ?? null;
    hit.ricochet = false;
    hit.plated = false;
    hit.armorBlocked = false;
    hit.fell = 0;
    hit.hurtNotice = null;
    // The one shield gate: the player's carried field (combat.shield, holtzman.js;
    // it only takes hits on its own player) or the target's own shield
    // (an enemy's profile.shield, rules/ai/enemy-shield.js). Each keeps its rules.
    if (this.combat.shield?.absorb(hit) || target.shield?.absorb(hit)) {
      hit.damage = 0;
      return 0;
    }
    const through = this.armorModel && !hit.armorless ? this.armorModel(this.armorRules,
      target === player ? this.armorRules.player : target.profile?.armor, target, hit, this.through) : null;
    const flatArmor = through?.flat;
    hit.plated = !!through?.plated;
    const blast = hit.push === FALL_PUSH.blast && this.staggerRule?.blast;
    const head = Boolean(hit.head), struck = target === player ? hit.raw : hit.raw * taken(target.profile?.strikeTaken, hit.strike),
      raw = through ? struck * through.share : struck;
    if (through && struck > 0 && (through.share === 0 || (flatArmor > 0 && flatArmor >= raw)) &&
        !(target === player && (vitals.invulnerable || vitals.sheltered))) {
      hit.armorBlocked = true;
      hit.ricochet = Boolean(hit.direction);
      hit.damage = 0;
      // A plate can stop fragments without anchoring the wearer. The area
      // hit has already passed the wall and shield checks. No hit credit.
      if (blast && !hit.direction) recordFallPush(target, hit, blast);
      return 0;
    }
    hit.damage = target === player
      ? vitals.hurt(raw, head, penetration, hit.armorless, Boolean(hit.melee), false, flatArmor)
      : target.takeDamage(raw, head, penetration, hit.armorless, flatArmor);
    if (hit.damage > 0) applyPain(target);
    if (target !== player && hit.damage > 0) {
      // A part with its own health (profile.partHealth) that runs out fells it.
      // The hit still counts only what it landed: the rest of the body's health
      // is the fall, not this hit's damage (no last number of the whole health).
      if (partSpent(target, hit.location, hit.damage)) hit.fell = target.takeDamage(target.health, false, null, true);
      staggerOnHit(target, hit, this.staggerRule);
      target.sway?.kick(target, hit);
    }
    const launch = hit.launch ?? blast;
    if (hit.damage > 0 && (target !== player || launch)) recordFallPush(target, hit, launch);
    if (target !== player) {
      const hurt = this.hurt;
      hurt.finalDamage = hit.damage; hurt.source = hit.source; hurt.sourceId = hit.sourceId;
      hurt.time = ai.sounds.time; hurt.normal = hit.normal;
      hit.hurtNotice = target.recordSourceHurt(hurt);
    }
    return hit.damage;
  }
  // Follow-up once deaths are settled (killed: this hit felled the enemy):
  // kill credit, the AI's damage notice, hit marker and number, the enemy's
  // reaction; for the player, the damage-direction arrow.
  // tone: the damage number's colour ("burn": orange).
  resolve(hit, options = {}) {
    const targetCombat = hit.target.combat;
    if (targetCombat && targetCombat !== this.combat) return targetCombat.damage.resolve(hit, options);
    const { killed = false, pellets = 0, point = null, marker = true, aimRadius, aimRoll, tone = null, sound } = options;
    const { player, ai } = this.combat, target = hit.target;
    // Only a confirmed player attack can report the victim's own position
    // when its bearing is missing. Never query the operator's current root.
    const origin = hit.from ?? (target.mob && hit.source === player ? target.position : null);
    if ((hit.armorBlocked || hit.ricochet) && hit.damage === 0) {
      // A stopped round reveals the muzzle. Fragments reveal the blast centre.
      // Report that point without granting sight or confirming damage.
      if ((hit.ricochet || hit.blast) && origin && hit.source === player && target.profile?.trace?.lastKnown) {
        target.noticeThreat(origin, "reported", false);
        this.notice.casualty = false;
        this.notice.from = origin;
        ai.notifyDamage(target, true, this.notice);
      }
      // The game's armour may show a bounce by its impact alone (bounce:
      // "impact"; tracer-effects.js breaks the round as on a wall either way).
      if (hit.ricochet && (hit.source === player || target === player) && this.armorRules?.bounce !== "impact")
        combatEvent(this.combat, "damage.ricochet", point ?? hit.point ?? target.position);
      return;
    }
    if (target === player) {
      if (hit.damage > 0 && hit.from) this.combat.hitFrom(hit.from);
      // A flinch must not hide a pending strike. A forced fall cancels it.
      if (this.combat.melee?.land > 0 && this.combat.strikeBlocked) this.combat.cancelStrike();
      if (hit.damage > 0 && !hit.armorless && !(this.combat.melee?.land > 0))
        this.combat.playAction(hit.head ? "hitHead" : "hitBody", 0.35);
      const event = this.combat.events?.take("damage.player", this.combat.eventActor ?? "combat");
      if (event) {
        const payload = event.a ||= {};
        payload.damage = hit.damage; payload.weakPoint = hit.weakPoint; payload.pellets = pellets;
        payload.tone = tone; payload.armorless = hit.armorless;
        payload.from = copyPoint(payload.from, hit.from);
      }
      return;
    }
    if (killed && hit.damage > 0) this.combat.creditKill(target);
    this.notice.casualty = killed;
    this.notice.from = target.profile?.trace?.lastKnown ? origin : hit.hurtNotice?.point ?? null;
    ai.notifyDamage(target, true, this.notice);
    const event = this.combat.events?.take("damage.enemy", this.combat.eventActor ?? "combat");
    if (event) {
      event.a = target.id;
      const payload = event.b ||= {};
      payload.damage = hit.damage; payload.weakPoint = hit.weakPoint; payload.pellets = pellets;
      payload.point = copyPoint(payload.point, point);
      payload.marker = marker;
      payload.aimRadius = aimRadius; payload.aimRoll = aimRoll;
      payload.killed = killed; payload.tone = tone;
      payload.sound = hit.plated && sound == null ? "plate" : sound;
    }
    target.receiveHit(hit.hurtNotice, ai.sight, ai.sounds, hit.damage, this.notice.from);
  }
  // The player's attack connected: HUD confirmation, and the kill cue once.
  confirm(downed, killCue) {
    this.combat.hitTime = 0.3;
    combatEvent(this.combat, "damage.confirm", downed, killCue);
  }
  // One immediate hit (melee, blast): apply, settle the death, follow up.
  deal(hit, options) {
    const combat = this.combat;
    const enemy = hit.target !== combat.player && !hit.target.combat;
    if (enemy && !hit.target.alive && hit.target.profile?.wreck) {
      hit.damage = 0;
      return hit;
    }
    this.apply(hit);
    const killed = enemy && combat.shotResolution.finishEnemyDeath(hit.target, hit.blast);
    // An enemy's blast can also catch its own squad. Use the same notice
    // and credit path as for an intercepted enemy bullet.
    if (enemy && this.friendlyFire && hit.source && hit.source !== combat.player && !hit.source.combat) {
      combat.shotResolution.finishFriendlyImpact(hit.sourceId, hit, killed);
      return hit;
    }
    const out = this.resolveOptions;
    for (const key in out) if (!options || !Object.hasOwn(options, key)) delete out[key];
    Object.assign(out, options);
    out.killed = killed;
    this.resolve(hit, out);
    if (hit.source === combat.player && enemy && !hit.armorBlocked)
      this.confirm(killed, killed && hit.damage > 0);
    return hit;
  }
}
