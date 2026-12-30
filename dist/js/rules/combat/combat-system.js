import { createFrameInput } from "../simulation/frame-input.js";
import { playerSound } from "../simulation/audio-events.js";
import { random as simulationRandom } from "../simulation/context.js";
import { actionPoseMethods } from "./action-pose.js";
import { direction, pelletFrame, kickScale } from "../simulation/combat-math.js";
import { combatEvent, combatId } from "../simulation/combat-events.js";
import { Vec3 } from "../../engine/lib/math/vec3.js";
import { createMelee, stepMeleeCooldown, stepMeleeLand } from "../simulation/melee.js";
import { modStats } from "./weapon-mods.js";
import { weaponMovement } from "../simulation/weapon-rules.js";
import { ShotResolution, SHOT_POLICIES } from "./shot-resolution.js";
import { CoverSystem } from "./cover.js";
import { AimRig } from "./aim-rig.js";
import { BLEED_SECONDS } from "../../content/combat/vitals.js";
import { EnemyFire } from "./enemy-fire.js";
import { StatusEffects } from "./status-effects.js";
import { Grenades } from "./grenades.js";
import { CardboardBox } from "./cardboard-box.js";
import { DamagePipeline } from "./damage.js";
import { emitGunshot } from "./gunshot-sound.js";
import { releaseSourceReceiver } from "../ai/source-notice.js";
import { FIREARM_SLOTS, ITEMS, MELEE_SLOT } from "../../content/inventory/items.js";
import { ballisticsOf } from "./ballistics.js";
import { mixin } from "../../engine/lib/mixin.js";
import { InputBuffer } from "../../engine/game/input-buffer.js";
import { HoltzmanShield } from "./holtzman.js";
import { releaseWeaponReserve, weaponEquipmentMethods } from "./weapon-equipment.js";
import { combatActionMethods } from "./combat-actions.js";
import { playerDeathMethods } from "./player-death.js";
import { reinforcementMethods } from "./reinforcement.js";
import { bindCare } from "./care-hooks.js";
import { weaponFamily } from "../../content/weapons.js";
import { ANIMATION } from "../simulation/animation-signals.js";
import { rulesOf } from "../../content/games/rules-of.js";

// The player's combat: the per-frame combat update, firing, unarmed strike,
// death and damage feedback. HUD and tracer adapters own presentation state;
// equipment and body action rule methods are mixed into CombatSystem below.

// The player's hurt voice plays at most this often (s).
const HURT_VOICE_GAP = 1.2;

function keepHeld(keys, equipment) {
  for (let i = keys.length - 1; i >= 0; i--)
    if (keys[i] !== null && keys[i] !== MELEE_SLOT && !equipment[keys[i]]) keys.splice(i, 1);
}
export class CombatSystem {
  get vitals() { return this.player.vitals; }
  get active() { return this.player.character.weapon; }
  set active(weapon) { this.player.character.weapon = weapon; }
  get offhand() { return this.player.character.offhand; }
  set offhand(weapon) { this.player.character.offhand = weapon; }
  seesEnemy(enemy) {
    const state = this.ai.playerViews?.[this.input.player];
    return state?.visibleEnemies ? state.visibleEnemies.has(enemy.id) && state.vision.contains(enemy.position) : enemy.visibleToPlayer;
  }

  constructor(player, ai, input, session, ports = {}, onDeath = () => {}, shared = null, playerIndex = 0) {
    const { presentation: view } = ports;
    this.eventObjects = new Map();
    Object.assign(this, { player, ai, input, session, view, onDeath });
    this.events = player.events;
    this.eventActor = playerIndex ? `combat:${playerIndex}` : "combat";
    if (playerIndex) this.nextEventId = playerIndex * 0x1000000;
    player.combat = this;
    this.shared = shared;
    this.frameInput = createFrameInput(player.bodyProfile?.animationDurations);
    view?.bind(this);
    this.hudView = ports.hud?.(this);
    // One pose per frame, from here (blended across clip changes).
    player.poseOwned = true;
    this.vitals.health = !session.raid?.elapsed
      ? (rulesOf(ai.map).startHealth ?? Math.min(this.vitals.maxHealth, session.health))
      : Math.min(this.vitals.maxHealth, session.health);
    player.character.armorSource = () => session.equipment;
    if (!this.vitals.bleedingEnabled) session.bleeding = 0;
    this.vitals.bleeding = session.bleeding;
    this.vitals.bleedTime = session.bleeding ? BLEED_SECONDS : 0;
    this.vitals.damageGuard = () => player.rollInvulnerable;
    this.vitals.onGuarded = () => player.rollBlocked();
    this.vitals.canTreat = () => !player.rolling;
    player.onRollStart = () => {
      this.vitals.cancelTreatment();
      player.healing = false;
      this.active?.runtime.cancelReload();
      this.aim.reset();
      ai.sounds.emit(player.position, 9, "roll", player);
    };
    bindCare(this);
    this.melee = createMelee();
    this.dead = false;
    this.outsideRemaining = null; // s left outside the mission area (mission-area.js)
    this.reinforcing = null;
    player.dead = this.vitals.dead;
    this.damage = new DamagePipeline(this, ports.damage?.(this));
    this.cover = shared?.cover ?? new CoverSystem(ai.world, ports.cover?.(ai.map), this);
    this.shotResolution = new ShotResolution(this);
    this.enemyFire = shared?.enemyFire ?? new EnemyFire(this, this.vitals, ports.enemyFire?.());
    this.status = shared?.status ?? new StatusEffects(this);
    this.weaponView = ports.equipment?.(this);
    this.weapons = new Map();
    this.selected = null;
    this.selectedSlot = null;
    this.holstered = false;
    this.drawRemaining = 0;
    this.hitTime = 0;
    this.shake = 0;
    // A blast's quake: the camera jittered every way (combat-view.js), apart
    // from the gun's kick along its shot (shake, kickDirection).
    this.quake = 0;
    this.kickDirection = new Vec3();
    this.hurtKick = new Vec3();

    this.elapsed = 0;
    this.fireBuffer = new InputBuffer();
    this.meleeBuffer = new InputBuffer();
    // Akimbo: right click fires the second pistol.
    this.altFireBuffer = new InputBuffer();
    this.tracers = ports.tracers?.(this);
    this.muzzle = new Vec3();
    this.hurtPoint = new Vec3();
    this.hurtSource = null;
    this.lastHurtVoice = -Infinity;
    this.action = null;
    this.emoteAt = null;
    this.treatHolster = null;
    this.offhandReload = false;
    this.frameKeys = new WeakMap();
    // Casts and fleets from the whole party share the same view identity map.
    this.nextFrameKey = playerIndex * 0x1000000;
    this.shotInput = { shooter: this.player, muzzle: this.muzzle, policy: SHOT_POLICIES[ballisticsOf(ai.map).exact ? "playerExact" : "player"] };
    this.aim = new AimRig(this, ports.aim?.(this));
    this.syncEquipment();
    this.tracers?.createTracerPool();
    this.hudView?.createHud();
    view?.initializeWeapons(this);
    this.feedback = ports.feedback?.(this);
    this.meleeCues = ports.melee?.(this);
    this.justDodge = ports.justDodge?.(this);
    this.grenades = new Grenades(this, ports.grenades?.(this));
    this.box = new CardboardBox(this, ports.box?.(this));
    this.shield = new HoltzmanShield(this, ports.shield?.(this));
    player.character.ports.useItem = (kind, source) => this.useItem(kind, source);
  }
  get movementRules() { return weaponMovement(this.active); }
  useQuick(index) {
    const kind = this.session.quickSlots[index];
    if (kind && !this.player.inventoryOpen) this.player.useItem(kind);
  }
  useItem(kind, source) {
    if (ITEMS[kind]?.dissolve) {
      if (this.dissolveRemaining > 0) return;
      const reverse = Boolean(this.dissolveHidden), duration = 1.4;
      combatEvent(this, "damage.dissolve", { duration, reverse });
      this.dissolveHidden = !reverse;
      this.dissolveRemaining = duration;
    }
    else if (ITEMS[kind]?.throwable) this.grenades.hold(kind);
    else if (ITEMS[kind]?.hide) { if (this.session.count(kind)) this.box.toggle(); }
    else return this.vitals.treat(kind, source);
  }
  // A grenade taken out puts the held gun away (stowed on the body);
  // update() draws it again after the throw.
  stowForGrenade() {
    if (!this.active || this.grenadeReturn) return;
    this.grenadeReturn = this.selectedSlot;
    this.holster();
  }
  // Akimbo: the pistol of gun slot 1 (index 0) or 2 (index 1).
  akimboGun(index) {
    const item = this.session.equipment[FIREARM_SLOTS[index]];
    return [this.active, this.offhand].find((w) => w?.instance.id === item?.id) || this.active;
  }
  shoot(model, rules, muzzle) {
    this.shield.open();
    this.muzzle.copy(muzzle);
    const aim = this.aim.captureShotAim();
    const input = this.shotInput;
    input.rules = rules;
    input.weakPointAimed = aim.weakPointAimed;
    input.weakTargets = aim.weakTargets;
    input.damageFactor = rules.drawDamage ? rules.drawDamage[0] +
      (rules.drawDamage[1] - rules.drawDamage[0]) * this.active.runtime.handling.drawn : 1;
    input.aimOnActor = aim.onActor;
    input.aim = aim.point;
    input.weaponKind = this.active.instance.kind;
    input.itemId = this.selected;
    const shot = this.shotResolution.prepareShot(input);
    // The hit X keeps the crosshair size of the moment this shot was fired.
    shot.aimRadius = this.aim.displayedRadius;
    const origin = shot.origin;
    const baseAim = aim.point;
    const forward = direction(baseAim, origin);
    this.player.signalAnimation(ANIMATION.fire);
    combatEvent(this, "weapon.flash", combatId(this, this.active), 0, rules.muzzleFlash !== false ? shot.lift ? this.muzzle : origin : null, rules.ammoKind);
    this.kickDirection.copy(forward).y = 0;
    this.kickDirection.normalize();
    const shotPixels =
      { pistol: 2.5, smg: 2.2, carbine: 2.2, shotgun: 4.1, marksman: 3.5, slingshot: 1 }[
        weaponFamily(this.active.instance.kind)
      ] ?? 2.5;
    const unitsPerPixel = kickScale(this.kickDirection, this.frameInput);
    this.shake = Math.min(
      unitsPerPixel * 5.5,
      this.shake +
        unitsPerPixel * shotPixels * modStats(this.active.instance).recoil,
    );
    emitGunshot(this.ai.sounds, this.muzzle, rules, this.player,
      this.active.instance.kind);
    const { pelletRight, pelletUp } = pelletFrame(forward);
    const pelletPhase = simulationRandom() * Math.PI * 2;

    for (let i = 0; i < rules.pellets; i++) {
      let direction;
      if (rules.pellets > 1 && rules.handling) {
        direction = this.aim.samplePelletDirection(origin, baseAim, shot.rules, i);
      } else if (rules.pellets > 1) {
        // One trigger pull has one aim axis. Pellets diverge from the muzzle
        // in an angular cone, rather than unrelated fixed-size screen targets.
        const angle = pelletPhase + i * 2.3999632297;
        const radius =
          Math.sqrt((i + simulationRandom()) / rules.pellets) *
          this.aim.pelletSpreadAngle;
        direction = forward
          .clone()
          .addScaledVector(pelletRight, Math.cos(angle) * radius)
          .addScaledVector(pelletUp, Math.sin(angle) * radius)
          .normalize();
      } else {
        direction = this.aim.sampleShotDirection(origin, baseAim, shot.rules);
      }
      this.shotResolution.resolvePellet(shot, direction, i);
    }
    this.aim.shot(rules);
    // ...and the crosshair roll this shot kicked in.
    shot.aimRoll = this.aim.roll;
    if (this.ai.diagnostics)
      console.info(
        "[REEDLINE COMBAT] " +
          JSON.stringify({
            event: "shot-launch",
            shotId: shot.id,
            weapon: this.active.instance.kind,
            itemId: this.selected,
            time: Number(this.elapsed.toFixed(6)),
            origin: origin.toArray(),
            aim: forward.toArray(),
            blockedMuzzle: Boolean(shot.muzzleBlock),
            pellets: rules.pellets,
            weakPointAimed: shot.weakPointAimed,
            projectileSpeed: rules.projectileSpeed,
            activeProjectiles: this.shotResolution.flight.active.length,
            rounds: this.active.instance.rounds,
          }),
      );
    this.shotResolution.finishShot(shot);
  }

  // Keep facing the camera through a buffered click or a pending strike
  // (player-controller.js look). A grenade has left on its click.
  get facesAim() {
    const kept = this.fireBuffer.pending || Boolean(this.offhand) && this.altFireBuffer.pending;
    return kept && !this.grenades.held && !this.box.worn && !this.player.inventoryOpen || this.melee.land > 0;
  }
  *update(dt, clickMovement, coordinated = false) {
    this.elapsed += dt;
    stepMeleeCooldown(this.melee, dt);
    if (this.melee.strike && this.strikeBlocked) this.cancelStrike();
    if (this.dead) { this.shield.update(dt); return; }
    if (stepMeleeLand(this.melee, dt)) this.landStrike();
    // A roll starting: its tumble sound, and it sheds burn stacks.
    if (this.player.rolling && !this.wasRolling) {
      playerSound(this.player, "roll", 1, this.player.position, this.player.dodge.state.direction);
      if (this.ai.playerViews) {
        for (const state of this.ai.playerViews) state.combat.grenades.fire.shed(this.player);
      } else this.grenades.fire.shed(this.player);
    }
    this.wasRolling = this.player.rolling;
    this.vitals.update(dt);
    if (this.vitals.dead) {
      this.shield.update(dt);
      combatEvent(this, "feedback.update", dt);
      this.fall();
      return;
    }
    // Sample the gun and the hands at the same shot age. Moving the gun
    // again after IK used to pull it out of both hands during recoil.
    const tps = this.frameInput?.thirdPerson;
    const mainPose = tps ? this.active?.runtime : null, offPose = tps ? this.offhand?.runtime : null;
    mainPose?.publishHold(this.aim.ads);
    offPose?.publishHold();
    // The roll poses itself (DodgeRoll: clip or procedural).
    this.posePlayer();
    yield "combat-input"; // Apply actor events before weapon handling / snapFiringHold.
    this.shotResolution.flight.advance(this.elapsed);
    if (this.vitals.dead) {
      this.shield.update(dt);
      combatEvent(this, "feedback.update", dt);
      this.fall();
      return;
    }
    this.drawRemaining = Math.max(0, this.drawRemaining - dt);
    const { player } = this, { character } = player;
    const { equipment, quick, care, reload, active, mainHeld, altHeld,
      mainPressed, altPressed } = player.readCombatInput();
    // On a map with its own hands an empty slot's key does nothing.
    if (rulesOf(player.map).loadout) keepHeld(equipment, this.session.equipment);
    const slotChanged = equipment.length || quick.length;
    // A held grenade is put away by another slot key or a roll.
    if (this.grenades.held && (player.rolling || slotChanged)) this.grenades.cancel();
    // Any other slot key takes the box off and picks the hand itself.
    if (this.box.worn && (equipment.length || quick.some(index => !ITEMS[this.session.quickSlots[index]]?.hide)))
      this.box.remove(false);
    this.box.update(dt);
    // The gun put away for a grenade comes back once the throw is over (or
    // the grenade is put away), unless a slot key picks something else.
    if (slotChanged) this.grenadeReturn = null;
    if (this.grenadeReturn && !this.grenades.held && !this.grenades.poseClip()) {
      const slot = this.grenadeReturn;
      this.grenadeReturn = null;
      this.equipSlot(slot);
    }
    // After a grenade throw no aiming or firing until both buttons are let go,
    // or a slot key picks a hand (the right button may stay held to aim it).
    if (this.grenadeInputLock && (slotChanged || !mainHeld && !altHeld))
      this.grenadeInputLock = false;
    if (this.grenadeInputLock) this.fireBuffer.clear();
    // Switching to another slot cancels an item cast (its own quick key does not).
    const treating = this.vitals.treatment?.kind;
    if (treating && (equipment.length || quick.some(index => this.session.quickSlots[index] !== treating)))
      this.vitals.cancelTreatment();
    let strikeWith = null;
    for (const slot of equipment) {
      if (slot === null) this.holster();
      else if (slot === MELEE_SLOT && this.active) strikeWith = this.active;
      else this.equipSlot(slot);
    }
    // The scripted step out of the landing hole can outlast the draw.
    // It alone has a stride. A shove or roll must discard the tap.
    this.meleeBuffer.update(dt, !!strikeWith && strikeWith === this.active);
    if (this.meleeBuffer.pending) {
      if (!active || !this.active || player.inventoryOpen || (this.strikeBlocked && !player.forced?.stride))
        this.meleeBuffer.clear();
      else if (!player.forced && this.drawRemaining <= 0) {
        this.meleeBuffer.clear();
        this.swing();
      }
    }
    for (const index of quick) this.useQuick(index);
    if (care) this.useItem(rulesOf(this.player.map).loadout.care);
    combatEvent(this, "hud.quick");
    // A click while the gun is still cycling fires the moment it is ready,
    // so tapping reaches the full fire rate.
    const age = this.vitals.eating ? 0 : dt; // A click while eating waits for its end.
    this.fireBuffer.update(age, mainPressed);
    this.altFireBuffer.update(age, altPressed);
    const buffered = this.fireBuffer.pending;
    // The guns each trigger works (akimbo: left slot 1, right slot 2). An
    // empty one is tried while its button is held, whatever its trigger, so
    // its gauge keeps shaking (WeaponRuntime DRY_SHAKE).
    const leftGun = this.offhand ? this.akimboGun(0) : this.active,
      rightGun = this.offhand ? this.akimboGun(1) : null;
    if (leftGun?.runtime) leftGun.runtime.triggerPressed = mainPressed;
    if (rightGun?.runtime) rightGun.runtime.triggerPressed = altPressed;
    const ready = this.drawRemaining <= 0 && !this.melee.strike?.firearm;
    const fire =
      active &&
      !this.grenadeInputLock &&
      !this.box.worn &&
      !this.player.inventoryOpen &&
      (!this.player.rolling || this.player.proneFire) &&
      !this.player.downed &&
      ((this.active?.runtime.rules.trigger === "semi" && !leftGun?.runtime?.dry
        ? buffered
        : mainHeld || buffered));

    // Akimbo reloads one pistol after the other, right then left (each its
    // own reload, sounds and motion).
    // An empty autoReload weapon (the slingshot) reloads on its own once
    // nothing stops it: a roll that cut its reload short leaves it to start
    // again here. Guns wait for R (weapon-cycle.js fire).
    const empty = this.active?.runtime?.rules.autoReload && !this.active.instance.rounds && !this.active.runtime.reloading;
    if ((reload || empty || this.active?.runtime.resumeReload) && !player.rolling && ready) {
      if (this.active?.runtime) this.active.runtime.resumeReload = false;
      const right = character.reload();
      if (this.offhand) {
        if (right) this.offhandReload = true;
        else character.reload(this.offhand);
      }
    }
    if (this.offhandReload && !this.active?.runtime.reloading) {
      this.offhandReload = false;
      character.reload(this.offhand);
    }
    yield "combat-input"; // Equipment events supply home holds before weapon stepping.
    if (this.active?.runtime) this.active.runtime.aimShare = this.aim.ads;
    this.active?.runtime.update(dt, mainPose);
    this.offhand?.runtime.update(dt, offPose);
    if (!rulesOf(this.player.map).thirdPerson) this.cover.markNear(this);
    if (!coordinated) this.cover.update(dt);
    // A cast (treatment) breaks on firing, rolling and aiming; running
    // neither breaks it nor starts while it runs.
    if (this.player.aiming) this.vitals.cancelTreatment();
    if (fire && !this.grenades.held && !this.player.sprinting && ready) {
      // A click during a treatment only stops it (the hands are empty).
      if (this.vitals.treatment) {
        // Eaten in a blink, the shot waits for it instead.
        if (!this.vitals.eating) this.fireBuffer.clear();
        this.vitals.cancelTreatment();
      } else if (!this.active) this.swing();
      else if (this.offhand) {
        // Akimbo: left click is the slot 1 pistol.
        if (character.fire(this.akimboGun(0))) this.fireBuffer.clear();
      } else if (character.fire()) this.fireBuffer.clear();
    }
    if (this.offhand && (this.altFireBuffer.pending || (altHeld && rightGun.runtime?.dry)) && !this.grenadeInputLock && !this.grenades.held && !this.box.worn &&
        active && !player.inventoryOpen && !player.rolling && !player.sprinting && !this.vitals.eating &&
        ready && character.fire(this.akimboGun(1))) {
      this.vitals.cancelTreatment();
      this.altFireBuffer.clear();
    }
    if (!coordinated) {
      this.enemyFire.update(dt);
      this.status.update(dt);
    }
    this.player.healing = Boolean(this.vitals.treatment);
    this.holsterForTreatment();
    for (const weapon of this.weapons.values())
      combatEvent(this, "weapon.flash", combatId(this, weapon), weapon === this.active || weapon === this.offhand ? weapon.runtime?.shotAge : Infinity);
    combatEvent(this, "tracer.update", dt);
    this.shake *= Math.exp(-dt * 12);
    this.quake *= Math.exp(-dt * 9);
    this.hurtKick.multiplyScalar(Math.exp(-dt * 22));
    this.hitTime -= dt;
    this.session.health = this.vitals.health;
    this.session.bleeding = this.vitals.bleeding;
    if (this.inventoryChanged) {
      this.inventoryChanged = false;
      this.session.notifyChange();
    }
    this.shield.update(dt);
    combatEvent(this, "hud.update");
    combatEvent(this, "feedback.update", dt);
    combatEvent(this, "melee.update", dt);
    combatEvent(this, "dodge.update");
    if (this.vitals.dead) this.fall();
  }
  // Player kills feed side-quest counters (enemy-on-enemy fire does not exist).
  creditKill(enemy) {
    this.takedowns = (this.takedowns ?? 0) + 1;
  }
  hitFrom(position) {
    this.emoteAt = null;
    playerSound(this, "hurt");
    // Butter's hurt voice, at most every HURT_VOICE_GAP s.
    if (this.elapsed - this.lastHurtVoice >= HURT_VOICE_GAP) {
      this.lastHurtVoice = this.elapsed;
      playerSound(this, "line", "hurt");
    }
    this.hurtSource = this.hurtPoint.copy(position);
    this.hurtKick.copy(this.player.position).sub(position);
    this.hurtKick.y = 0;
    this.hurtKick.normalize().multiplyScalar(0.025);
  }
  cameraKick() {
    const e = this.events?.take("combat.cameraKick", this.eventActor);
    if (!e) return;
    e.a = this.elapsed; e.b = this.quake; e.c = this.shake;
    const d = e.d ||= { direction: {}, hurt: {} };
    d.direction.x = this.kickDirection.x; d.direction.y = this.kickDirection.y; d.direction.z = this.kickDirection.z;
    d.hurt.x = this.hurtKick.x; d.hurt.y = this.hurtKick.y; d.hurt.z = this.hurtKick.z;
  }

  dispose() {
    releaseSourceReceiver(this.player);
    this.shotResolution.flight.clear();
    this.aim.dispose();
    if (!this.shared) {
      this.enemyFire.dispose();
    }
    this.feedback?.dispose();
    this.meleeCues?.dispose();
    this.justDodge?.dispose();
    this.box.dispose();
    this.shield.dispose();
    this.vitals.treatment = null;
    for (const weapon of this.weapons.values()) {
      weapon.runtime?.cancelReload();
      releaseWeaponReserve(weapon);
    }
    this.view?.dispose(this);
  }
}

mixin(CombatSystem, actionPoseMethods, weaponEquipmentMethods, combatActionMethods, playerDeathMethods, reinforcementMethods);
