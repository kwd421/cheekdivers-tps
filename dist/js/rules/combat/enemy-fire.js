import { GUN_FLASH_LIFE } from "../../content/weapons.js";
import { HeldWeapon } from "./held-weapon.js";
import { combatEvent, combatId } from "../simulation/combat-events.js";
import { Vec3 } from "../../engine/lib/math/vec3.js";
import { rangedReach } from "../ai/tactics.js";
import { ENEMY_MELEE_RULES, canMeleeAttack, meleeLands, meleeWindup, meleeLine, meleeDamage, meleeTargetPosition } from "../simulation/enemy-melee.js";
import { createWeaponInstance } from "../simulation/weapon-rules.js";
import { AiFireWindow } from "./ai-fire-window.js";
import { CombatAdvance } from "../ai/combat-advance.js";
import { enemyWeaponKind } from "../ai/archetypes.js";
import { mixin } from "../../engine/lib/mixin.js";
import { enemyShotMethods } from "./enemy-fire-shot.js";
import { enemyMuzzle } from "./ballistics.js";
import { ANIMATION } from "../simulation/animation-signals.js";
import { createEnemyAbilities } from "../ai/enemy-abilities.js";
import { EnemyRangeAttack } from "./enemy-range-attack.js";
import { knockedDown, knockedOver } from "../simulation/knock.js";
import { rulesOf } from "../../content/games/rules-of.js";


export class EnemyFire {
  constructor(combat, vitals, view) {
    this.combat = combat;
    this.view = view;
    this.vitals = vitals;
    this.records = [];
    for (const enemy of combat.ai.enemies) this.add(enemy, Boolean(combat.ai.diagnostics));
    combat.ai.onSpawn?.((enemy) => this.add(enemy));
    combat.ai.onDespawn?.((enemy) => this.remove(enemy));
    if (combat.ai.diagnostics) combatEvent(combat, "enemy.setupEnd");
  }
  add(enemy, setup = false) {
    if (enemy.profile.inert && !enemy.profile.wakeOnHit) return;
    const kind = enemyWeaponKind(enemy.profile, enemy.route);
    const melee = enemy.profile.tactic === "charge", armed = Boolean(kind) && !melee;
    const attackSpec = enemy.profile.rangeAttack;
    const { ai } = this.combat;
    const visual = {};
    const fixedWeapons = enemy.bodyProfile.fixedWeapons;
    const record = {
      enemy,
      visual,
      melee,
      aimTime: 0,
      cooldown: 1.0,
      target: new Vec3(),
      selection: { current: new Vec3(), aim: new Vec3() },
      // Dedicated synchronous query scratch, separate from selected/committed aim.
      friendlyOrigin: new Vec3(),
      friendlyDelta: new Vec3(),
      friendlyChest: new Vec3(),
      friendlyLane: { flight: true, whole: true, padding: .08, maxDistance: 0, normalOut: new Vec3() },
      allyBlockedTime: 0, allyBlocker: null,
      pending: { ready: false, sampled: false, radial: 0, turn: 0, direction: new Vec3(), end: new Vec3(), origin: null, lift: 0 },
      weapons: [],
      barrelIndex: 0,
      get runtime() { return this.weapons[this.barrelIndex]?.runtime ?? null; },
      get fixedWeapon() { return fixedWeapons?.[this.barrelIndex]; },
      // The gun's muzzle (gun space) and its world point (muzzle()).
      muzzlePoint: !armed || fixedWeapons ? null : enemyMuzzle(ai.map, kind, enemy.profile.weaponLook),
      muzzleAt: new Vec3(),
      fireWindow: attackSpec ? null : AiFireWindow.forEnemy(enemy, melee),
      abilities: createEnemyAbilities(enemy.profile, (source, radius, reinforcement, report) => {
        // A shout (the alarm call, heard as the battle cry); a patrol also fires its flare.
        ai.sounds.emit(source.position, radius, "alarm", source, report || source.lastSeen || source.threat.point);
        if (reinforcement) ai.patrolWaves?.signal(source, report);
      }, (source, report) => {
        if (!ai.patrolWaves?.canSignal(source, report)) return false;
        if (report) return true;
        const target = source.focusPlayer;
        return !target?.equipmentAim && (!source.profile.requireVisualContact ||
          (target && source.hasFiringSight(target, ai.sight)));
      }, this.combat),
    };
    record.shotInput = { shooter: enemy, onMuzzleAbort: attackSpec ? null : () => this.cancelShot(record) };
    record.shotFactors = {};
    record.shotCue = { variant: 0 };
    if (record.fireWindow || attackSpec?.melee) record.cooldown = 0;
    if (armed && !attackSpec) enemy.combatAdvance = new CombatAdvance(enemy);
    if (record.fireWindow) {
      record.fireWindow.onActionEnd = () => enemy.combatAdvance.noteFiredAction();
    }
    // One owner for attack timing. AI queries this record instead of keeping
    // a second movement-lock timer, including preparation across window edges.
    enemy.committedAttack = () => this.committedAction(record);
    this.byId ||= new Map();
    this.byId.set(enemy.id, record);
    combatEvent(this.combat, "enemy.weaponCreate", enemy.id, kind, melee, setup);
    for (let i = 0; armed && i < (fixedWeapons?.length ?? 1) && attackSpec?.kind !== "throw"; i++) {
      const instance = createWeaponInstance(kind, enemy.route.reserve ?? (kind === "marksman" ? 16 : 40));
      const runtime = new HeldWeapon(this.combat, record, instance, {
        actorMode: "npc",
        // An attack spec, or the map's rule (FIELD_ENEMIES.infiniteAmmo), never runs dry.
        infiniteAmmo: Boolean(attackSpec || rulesOf(ai.map).enemyRules?.infiniteAmmo),
        weaponRules: rulesOf(ai.map).enemyRules?.weaponRules ?? {},
        shotInterval: attackSpec?.shotInterval,
        onShot: (_model, rules) => this.shoot(record, rules, this.muzzle(record, record.muzzleAt)),
        onSound: (event, type) => {
          if (event === "shot") return;
          const at = enemy.position, playerAt = this.combat.player.position;
          const dx = at.x - playerAt.x, dy = at.y - playerAt.y, dz = at.z - playerAt.z;
          const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (distance < 35) this.combat.ai.audio.weapon(event, type,
            Math.max(0.08, 1 - distance / 35) * 0.65, enemy.position);
        },
      });
      const weapon = { instance, runtime, flashing: false };
      record.weapons.push(weapon);
      if (i === 0) enemy.character.weapon = weapon;
      combatEvent(this.combat, "enemy.bindRuntime", enemy.id, runtime.id);
    }
    // Share the equipped weapon's effective reach with perception/decisions.
    // Read the runtime rules lazily so attachments remain authoritative.
    enemy.fireLine = () => Boolean(this.selectAim(record));
    if (attackSpec) {
      const range = attackSpec.range ?? rangedReach(enemy);
      record.rangeAttack = new EnemyRangeAttack(enemy, { ...attackSpec, range });
      enemy.rangeMovement = (player, due) => record.rangeAttack.move(player, due, ai);
      enemy.rangeAttack = record.rangeAttack;
      if (record.runtime) {
        // `reach`: how far its rounds fly, when farther than it starts to fire from.
        const { damage, blast, projectileSpeed, armorPiercing, reach = range } = attackSpec;
        record.rangeShotRules = { ...record.runtime.rules,
          ...(attackSpec.range !== undefined && { range: reach, flightReach: reach }),
          ...(damage !== undefined && { damage, distanceFalloff: false, critRate: 0, armorPiercing }),
          ...(attackSpec.status && { status: attackSpec.status }),
          ...(projectileSpeed !== undefined && { projectileSpeed }),
          ...(attackSpec.projectileLook && { projectileLook: attackSpec.projectileLook }),
          ...(enemy.profile.rangeOnlyAfterContact && { pellets: 1, blast }) };
      }
    }
    this.records.push(record);
  }
  endWarning(record) {
    if (!record.warned) return;
    combatEvent(this.combat, "enemy.warningHide", record.enemy.id);
    record.warned = false;
  }
  // Only active barrels need a clock. The terminal edge must reach a
  // client even if its next visual sample is several frames away.
  updateGuns(record, dt) {
    for (let i = 0; i < record.weapons.length; i++) {
      const gun = record.weapons[i];
      if (dt !== undefined) gun.runtime.update(dt);
      if (!gun.flashing) continue;
      const age = gun.runtime.shotAge;
      gun.flashing = dt !== undefined && age < GUN_FLASH_LIFE;
      combatEvent(this.combat, "enemy.flash", record.enemy.id, gun.flashing ? age : Infinity, i);
    }
  }
  hideWarnings() {
    this.pauseTriggers();
    for (const record of this.records) {
      this.endWarning(record);
      record.enemy.firePhase = null;
    }
  }
  remove(enemy) {
    const record = this.byId?.get(enemy.id);
    if (!record) return;
    this.records.splice(this.records.indexOf(record), 1);
    const ids = record.weapons.map(({ runtime }) => combatId(this.combat, runtime));
    combatEvent(this.combat, "enemy.remove", enemy.id, ids);
    if (!this.view) {
      for (const id of ids) this.combat.eventObjects.delete(id);
      this.byId.delete(enemy.id);
    }
  }
  dispose() {
    this.pauseTriggers();
    for (const record of this.records) this.view?.disposeWarning(record);
  }
  pauseTriggers() {
    // Shoot.OnPause/OnStop release intent without rewriting action clocks.
    for (const record of this.records) record.fireWindow?.releaseTrigger();
  }
  update(dt) {
    const { ai } = this.combat;
    for (const record of this.records) {
      const { enemy, runtime, weapons } = record;
      const player = this.target(enemy);
      // A wounded unit bleeding out on its constitution falls here.
      if (enemy.alive && enemy.constitution?.update(dt, enemy.vitals)) this.combat.shotResolution.finishEnemyDeath(enemy);
      if (enemy.alive) for (const ability of record.abilities) ability.tick?.(dt, enemy);
      enemy.firePhase = null;
      enemy.firingStance = false;
      enemy.signaling = false;
      enemy.signalWindup = 0;
      enemy.waitingForAlly = false;
      enemy.meleeWinding = false;
      // Weapon clocks keep running during brief reactions; those reactions
      // gate attacks below, not an already-started reload or recovery.
      // Off every screen an enemy neither attacks nor calls (enemyRules.onScreenOnly, field-combat.js).
      if (!enemy.alive || enemy.arrival || enemy.profile.inert || enemy.frozen || enemy.forced ||
          (!enemy.committedMotion && !record.rangeAttack?.lockedDash &&
            (!player || (!player.equipmentAim && (player.combat?.vitals ?? this.vitals).dead) ||
            (rulesOf(ai.map).enemyRules?.onScreenOnly && !ai.onScreen?.(enemy))))) {
        record.fireWindow?.clear();
        record.rangeAttack?.interrupted();
        if (record.rangeAttack) for (const ability of record.abilities) ability.interrupt?.();
        if (record.rangeAttack) {
          record.aimTime = 0;
          record.meleeCueStarted = false;
        }
        enemy.combatAdvance?.clear();
        this.updateGuns(record);
        continue;
      }
      record.cooldown = Math.max(0, record.cooldown - dt);
      if (runtime) this.updateGuns(record, dt);
      if (record.rangeAttack) {
        // A landed dash swings its strike row; otherwise the melee row in reach.
        const attack = record.rangeAttack, strike = attack.strike, spec = strike ?? attack.spec.melee;
        // An ability (enemy-abilities.js) can take the turn between attacks; the
        // attack's clocks still run.
        let claimed = false;
        if (enemy.state === "combat" && !attack.active && !attack.committed(record) && !strike && !record.meleeCueStarted && !attack.lunge?.running)
          for (const ability of record.abilities) claimed = ability.update(dt, enemy, player) || claimed;
        if (claimed) {
          record.aimTime = 0;
          attack.update(dt, player, record, this.combat, true);
          continue;
        }
        const body = player?.damageBody;
        const contact = spec && player && meleeTargetPosition(enemy.position, player.position, body);
        // A committed ram owns contact. Starting a second, tracking bite
        // here would hit someone who has already sidestepped the nose.
        const melee = spec && !(attack.jump && (attack.lunge.running || attack.lockedDash)) &&
          (strike || record.meleeCueStarted || attack.confirmed(player) && attack.inMelee(contact));
        if (melee) {
          if (attack.active) attack.finish();
          if (!record.meleeCueStarted) record.aimTime = 0;
          this.swing(dt, player, record, contact, body, spec);
        }
        attack.update(dt, player, record, this.combat, melee);
        if (attack.jump) {
          if (attack.strike && player) {
            attack.jump.contact = enemy.clock;
            this.swing(dt, player, record, contact, body, attack.strike, true);
          }
          attack.stepJump();
        }
        continue;
      }
      // Decisions sample sight periodically. Recheck the live target before
      // preparing or firing between those samples.
      const rangedIntent = enemy.attackIntent?.type === "ranged";
      const hasRangedSight = rangedIntent && enemy.hasFiringSight(player, ai.sight);
      if (rangedIntent && !hasRangedSight) this.cancelShot(record);
      const windowAimDt = record.fireWindow?.advance(dt) ?? 0;
      // Authored ADS intent follows stationary preparation/firing. This does
      // not replace tactical windup/windows with the weapon's .6-second ADS.
      runtime?.updateHandling(dt, Boolean(!record.melee && !enemy.weaponDry &&
        enemy.state === "combat" && hasRangedSight &&
        !runtime.reloading && runtime.instance.rounds > 0 &&
        record.cooldown <= 0 && record.fireWindow?.phase !== "interval" &&
        !enemy.threat.reacting &&
        !enemy.crowdYield && !enemy.yieldedThisFrame &&
        !enemy.combatAdvance?.blocksFire && !enemy.advancedThisFrame));
      // Depletion must not wait for a clear firing lane or an unblocked ally.
      if (
        runtime &&
        weapons.every(({ instance }) => instance.rounds <= 0 && instance.reserve <= 0)
      )
        enemy.weaponDry = true;
      if (enemy.weaponDry) {
        record.fireWindow?.clear();
        enemy.combatAdvance?.clear();
      }
      // Reload readiness is independent of attack intent, lanes and allies.
      // Preserve melee/dry weapons and an already-running reload clock.
      if (runtime) for (const weapon of weapons)
        if (!weapon.runtime.reloading && weapon.instance.rounds <= 0 && weapon.instance.reserve > 0)
          enemy.character.reload(weapon);
      enemy.reloading = Boolean(runtime?.reloading);
      if (
        !enemy.reloading &&
        !enemy.crowdYield && !enemy.yieldedThisFrame &&
        !enemy.threat.reacting &&
        enemy.state === "combat" &&
        record.abilities.some(ability => ability.update(dt, enemy, player))
      ) continue;
      if (enemy.threat.reacting) {
        for (const ability of record.abilities) ability.interrupt?.();
        record.meleeCueStarted = false;
        // Pause a ranged windup while the same visible fight continues.
        // Melee and lost contact still reset; no attack executes while reacting.
        if (
          enemy.state !== "combat" ||
          record.melee ||
          enemy.weaponDry ||
          !enemy.canSee ||
          !enemy.attackIntent
        ) {
          record.aimTime = 0;
          record.fireWindow?.interrupt();
        }
        enemy.firingStance = true;
        continue;
      }
      if (enemy.crowdYield || enemy.yieldedThisFrame) {
        record.fireWindow?.interrupt();
        record.aimTime = record.allyBlockedTime = 0;
        continue;
      }
      // AI movement runs first. Retain the terminal movement-frame gate even
      // after the completion event clears the active sub-action.
      if (enemy.combatAdvance?.blocksFire || enemy.advancedThisFrame) {
        record.fireWindow?.interrupt();
        record.aimTime = record.allyBlockedTime = 0;
        enemy.attackIntent = null;
        continue;
      }
      const distance = Math.hypot(
        enemy.position.x - player.position.x,
        enemy.position.z - player.position.z,
      );
      const melee = record.melee || enemy.weaponDry;
      const body = player.damageBody, contact = meleeTargetPosition(enemy.position, player.position, body);
      // Only a new burst needs weapon reach. Both phases need sight.
      // A started swing finishes, landing only if still in melee reach.
      const committed = melee ? record.aimTime > 0 : this.committedAction(record) === "ranged";
      const canAttack =
        enemy.state === "combat" &&
        enemy.attackIntent &&
        (melee
          ? (enemy.canSee || committed) && canMeleeAttack(enemy.position, contact, record)
          : hasRangedSight && (distance <= rangedReach(enemy) || committed));
      if (!canAttack) {
        record.fireWindow?.interrupt();
        record.meleeCueStarted = false;
        record.allyBlockedTime = 0;
        record.aimTime = 0;
        continue;
      }
      if (melee) {
        this.swing(dt, player, record, contact, body);
        continue;
      }
      const selected = this.selectAim(record);
      if (!selected) {
        this.cancelShot(record);
        continue;
      }
      const sightTarget = selected.current;
      if (this.friendlyInLine(record, sightTarget)) {
        record.fireWindow?.interrupt();
        record.allyBlockedTime = (record.allyBlockedTime || 0) + dt;
        record.aimTime = 0;
        enemy.waitingForAlly = true;
        enemy.firingStance = true;
        enemy.navigator.stop();
        if (record.allyBlockedTime >= 0.65 && enemy.beginCrowdYield(sightTarget))
          record.allyBlockedTime = 0;
        continue;
      }
      record.allyBlockedTime = 0;
      if (record.fireWindow) {
        const timing = record.fireWindow;
        // Only a completed firing-action event requests a short combat advance.
        // Readiness/reload alone still does not request closer approach.
        enemy.firingStance = true;
        if (runtime.reloading || !runtime.instance.rounds) {
          timing.interrupt();
          enemy.firePhase = "reload";
          continue;
        }
        record.target.copy(selected.aim);
        if (!this.aimable(record.target)) {
          this.cancelShot(record);
          continue;
        }
        if (this.friendlyInLine(record, record.target)) {
          timing.interrupt();
          enemy.waitingForAlly = true;
          continue;
        }
        const request = timing.request(windowAimDt);
        enemy.firePhase = timing.phase === "interval" ? "recovery"
          : timing.phase === "fire" ? "fire" : "aim";
        // The marksman's aim line fills over the shoot delay.
        if (enemy.route.role === "marksman" && enemy.firePhase === "aim" && timing.aimElapsed > 0) {
          record.warned = true;
          combatEvent(this.combat, "enemy.warningShow", enemy.id, timing.aimElapsed / timing.delay, record.target);
        }
        if (!request) continue;
        // Source Shoot stops movement on execution and every active update.
        enemy.navigator.stop();
        // The action always sends hold plus its independent semi edges. The
        // equipped trigger/cycle decides which request can produce a bullet.
        if (!(runtime.rules.trigger === "semi" ? request.edge : request.held))
          continue;
        if (enemy.character.fire(weapons[record.barrelIndex])) {
          timing.noteShot();
          record.hasFired = true;
          // Alternating mounts keep the equipped gun's cadence.
          record.barrelIndex = (record.barrelIndex + 1) % weapons.length;
          record.runtime.cooldown = Math.max(record.runtime.cooldown, runtime.cooldown);
        }
        continue;
      }
    }
    // Shoot.OnUpdate sends its terminal edge/hold before EndAction. A second
    // pass closes even safety-suppressed windows without bypassing any gate.
    for (const record of this.records) {
      if (record.warned && (record.enemy.firePhase !== "aim" || !record.fireWindow.aimElapsed)) this.endWarning(record);
      record.fireWindow?.completeUpdate();
    }
  }
  swing(dt, player, record, contact, body, spec, onContact = false) {
    if (record.cooldown > 0) return;
    const { enemy } = record, { ai } = this.combat;
    const windup = spec?.delay ?? meleeWindup(enemy.profile);
    enemy.firingStance = true;
    enemy.meleeWinding = true;
    // The windup tell and the strike animation both use this release time.
    if (onContact) {
      record.meleeBearing = enemy.yaw;
      record.aimTime = windup;
    } else if (!record.aimTime) {
      if (spec) {
        const dx = contact.x - enemy.position.x, dz = contact.z - enemy.position.z;
        record.meleeBearing = dx || dz ? Math.atan2(dx, dz) : enemy.yaw;
      }
      if (spec?.windupCue) ai.audio.cue(spec.windupCue, { at: enemy.position });
      enemy.signalAnimation(ANIMATION.melee, { lead: windup });
      const jump = record.rangeAttack?.jump;
      if (jump) { jump.contact = enemy.clock + windup - dt; jump.shown = true; }
    }
    if (spec) record.rangeAttack.face(record.meleeBearing);
    record.meleeCueStarted = true;
    record.aimTime += dt;
    enemy.meleeWindup = Math.min(1, record.aimTime / windup);
    if (record.aimTime < windup) return;
    combatEvent(this.combat, "enemy.melee", enemy.id);
    const { from, to } = meleeLine(enemy.position, contact);
    const block = ai.sight.traceSolid(from, to);
    const reaches = spec ? record.rangeAttack.meleeLands(contact, record.meleeBearing, spec) : meleeLands(enemy.position, contact);
    if (reaches && (!block || block.record === body)) {
      const damage = spec?.damage ?? meleeDamage(enemy.profile);
      if (body) {
        const fell = this.combat.cover.damage(body, damage, "melee");
        combatEvent(this.combat, "damage.cover", { point: to, fell, cover: combatId(this.combat, body) });
      } else {
        // Melee armour piercing is the row's or its attack's (`armorPiercing`).
        const armorPiercing = Boolean(spec?.armorPiercing ?? record.rangeAttack?.spec.armorPiercing);
        const hit = this.combat.damage.deal({ target: player, raw: damage,
          source: enemy, sourceId: enemy.id, from: enemy.position, melee: true, armorPiercing });
        // A melee row's `status` (status-effects.js) lands with its damage.
        if (spec?.status && hit.damage > 0) this.combat.status.apply(player, spec.status, enemy);
        // Push along the committed swing (metres), or knock down in place (seconds).
        if ((spec?.knock || spec?.knockdown) && hit.damage > 0 && !player.dead && !player.vitals?.dead && "downed" in player) {
          const dir = { x: Math.sin(record.meleeBearing), z: Math.cos(record.meleeBearing) };
          if (spec.knockdown) player.forced = knockedOver(dir, spec.knockdown);
          else if (!player.downed) player.forced = knockedDown(dir, spec);
        }
      }
    }
    record.aimTime = 0;
    record.meleeCueStarted = false;
    record.cooldown = spec ? spec.duration - windup : ENEMY_MELEE_RULES.recovery;
    if (spec && spec === record.rangeAttack.strike) record.rangeAttack.struck();
  }
}

mixin(EnemyFire, enemyShotMethods);
