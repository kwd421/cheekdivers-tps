import { GUN_SLOTS, MELEE_SLOT } from "../../content/inventory/items.js";
import { createWeaponModel, createMeleeModel, prepareWeaponSight, selectWeaponAttachments, showWeaponVariants } from "../actors/weapon-models.js";
import { gearReserve } from "../actors/weapon-model-rules.js";
import { releaseHoldPose } from "../actors/weapon-hold-poses.js";
import { stopHandKick } from "../../engine/render/actors/clip-layer.js";
import { acquireRuntimeObject, defineRuntimeObject, releaseRuntimeObject } from "../core/runtime-objects.js";
import { createGunFlash } from "../fx/muzzle-flashes.js";
import { prepareBlockers } from "../game/occlusion-stencil.js";
import { RigidVisualCache } from "../../engine/core/rigid-visual-cache.js";
import { weaponTraits, WEAPONS, MELEE_WEAPONS } from "../../content/weapons.js";
import { AMMO_RULES } from "../../rules/combat/ammunition.js";
import { rulesOf } from "../../content/games/rules-of.js";
import { MEDKITS } from "../../content/combat/vitals.js";
import { throwableOf } from "../../rules/combat/grenades.js";
import { grenadeModel, biteModel, handSeats } from "./grenade-models.js";
import * as THREE from "three";

const playerWeaponVisuals = new RigidVisualCache(16);
const ejectAt = new THREE.Vector3(), ejectDir = new THREE.Vector3();

function buildVisual(kind) {
  const model = createWeaponModel(kind, undefined, true);
  // Fit the player's raised sights when stocking the pool, never on aim.
  prepareWeaponSight(model);
  // rules.muzzleFlash false (the slingshot): no flash at all.
  const weapon = WEAPONS[kind];
  const flash = weapon?.rules.muzzleFlash === false ? null : createGunFlash(model.size, weapon?.visual.flashScale);
  if (flash) model.muzzle.add(flash.root);
  playerWeaponVisuals.compile(
    model.root,
    kind,
    new Set([
      model.slide,
      model.pump,
      model.magazine,
      model.muzzle,
      model.attachmentGroup,
      // A GLB gun's model slot: its hold poses move it (actors/weapon-hold-poses.js).
      ...(model.modelSlot ? [model.modelSlot] : []),
    ]),
  );
  // Built guns have no GLB slot for the carry pose. After the rigid
  // groups are compiled, let the whole assembly follow the hands.
  if (!model.modelSlot) {
    const group = new THREE.Group();
    group.add(...model.root.children);
    model.root.add(group);
    model.modelSlot = group;
  }
  model.root.heldVisual = { model, flash };
  model.magazineHome = model.magazine.position.clone();
  return model.root;
}

function disposeVisual(root) {
  showWeaponVariants(root.weaponModel);
  root.traverse(o => {
    if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose();
    if (o.material && !o.material.userData?.shared) o.material.dispose();
  });
}

const holdPools = new Map(Object.keys(WEAPONS).map(kind =>
  [kind, defineRuntimeObject(gearReserve(kind, 2, true), () => buildVisual(kind), { dispose: disposeVisual, prepared: prepareBlockers })]));
const meleePools = new Map(Object.keys(MELEE_WEAPONS).map(kind =>
  [kind, defineRuntimeObject(gearReserve(kind, 1, true), () => createMeleeModel(kind))]));

export class WeaponEquipmentView {
  constructor(combat) {
    this.combat = combat;
    this.scene = combat.view.render.scene;
    this.stowed = [];
    this.stowedSlots = GUN_SLOTS.map(() => ({}));
    this.melee = null;
    const rules = rulesOf(combat.ai?.map);
    if (rules.thirdPerson) {
      this.care = rules.loadout?.care;
      for (const player of combat.ai.players ?? [combat.player]) player.view.items = this;
    }
  }
  // The local mirror has the active cast and the actual grenade kind.
  // Party rows share only the healing flag, never a guessed throw.
  syncItems(view) {
    const { combat } = this, { player, model } = view, local = player === combat.player;
    const held = local && combat.grenades?.held, cast = combat.vitals.treatment;
    const healing = local ? cast && cast.kind === this.care : player.healing;
    if (!held && !healing && !view.charge && !view.bite) return;
    const busy = local ? combat.fists || combat.offhand || combat.channel || combat.melee?.land > 0 ||
      combat.active && (combat.drawRemaining > 0 || combat.active.runtime?.reloading) :
      player.partyStrike || player.partyMelee?.melee;
    const free = !busy && !player.dead && !player.rolling && !player.vehicle && !view.handwheel &&
      !player.extracted && !player.forced && !player.remoteForced && !model.ragdolled();
    const grip = free && held && handSeats[throwableOf(held)];
    if (view.charge && view.chargeSeat !== grip) this.releaseCharge(view);
    if (grip && !view.charge) {
      view.charge = acquireRuntimeObject(this.scene, grenadeModel(throwableOf(held)));
      view.chargeSeat = grip;
    }
    if (view.charge && !view.charge.parent) model.setHandItem(view.charge, grip);
    const food = MEDKITS[this.care];
    if (!free || !food?.whole || !healing || held) {
      if (view.bite) { releaseRuntimeObject(view.bite); view.bite = null; view.bitePhase = 0; }
      return;
    }
    if (!view.bite) {
      view.bite = acquireRuntimeObject(this.scene, biteModel);
      view.biteStart = combat.elapsed;
      if (view.bite) model.setHandItem(view.bite, handSeats.bite);
    }
    view.bitePhase = local ? 1 - cast.remaining / cast.duration :
      Math.min(1, (combat.elapsed - view.biteStart) / food.seconds);
  }
  releaseCharge(view) {
    // An equipment change may already have replaced this grip with an axe.
    if (view.charge.parent) view.model.setHandItem(null);
    releaseRuntimeObject(view.charge);
    view.charge = null;
  }
  buildWeaponVisual(instance) {
    const root = acquireRuntimeObject(this.scene, holdPools.get(instance.kind)) ?? buildVisual(instance.kind);
    const visual = root.heldVisual, { model, flash } = visual;
    // A pooled gun comes back as built, not in its last holder's pose.
    releaseHoldPose(model);
    selectWeaponAttachments(model, instance.parts);
    root.position.set(0, 0, 0);
    root.rotation.set(0, 0, 0);
    root.scale.setScalar(1);
    root.visible = true;
    model.posed = false;
    if (model.sightMount) model.sightMount.visible = false;
    stopHandKick(model);
    model.slide.position.z = model.pump.position.z = 0;
    model.magazine.position.copy(model.magazineHome);
    model.reloadPose.active = false;
    flash?.show(Infinity);
    return visual;
  }
  release(weapon) {
    const root = weapon.model?.root;
    if (!root) return;
    this.combat.player.model.forgetWeapon?.(weapon.model);
    this.combat.feedback?.releaseSubtree(this.combat.player.root, root);
    if (releaseRuntimeObject(root)) return;
    root.removeFromParent();
    disposeVisual(root);
  }
  // A shot's spent wrapper (the game's rule `wrappers`; user 2026-12-18): out
  // of the gun's eject point (visual.eject) in its round's colour (ammo: its
  // kind, ammunition.js wrapper). A gun with a stroke (the shotgun's pump)
  // throws it when the stroke is back (weapon-events.js); others at once.
  eject(model, ammo) {
    if (!model?.eject || !rulesOf(this.combat.ai?.map).wrappers) return;
    model.wrapperDue = ammo;
    if (!model.stroke) this.ejectWrapper(model);
  }
  ejectWrapper(model) {
    const ammo = model.wrapperDue;
    model.wrapperDue = null;
    if (!model.root.visible || !model.root.parent) return;
    model.root.updateWorldMatrix(true, false);
    ejectAt.copy(model.eject).applyMatrix4(model.root.matrixWorld);
    ejectDir.copy(model.ejectDir).transformDirection(model.root.matrixWorld);
    this.throwWrapper(ammo);
  }
  // A gun no one holds (a sentry's): out of `point` (an Object3D on its gun)
  // along `direction` (in point's frame).
  ejectFrom(point, direction, ammo) {
    if (!point || !rulesOf(this.combat.ai?.map).wrappers) return;
    point.updateWorldMatrix(true, false);
    ejectAt.setFromMatrixPosition(point.matrixWorld);
    ejectDir.copy(direction).transformDirection(point.matrixWorld);
    this.throwWrapper(ammo);
  }
  throwWrapper(ammo) {
    this.combat.tracers.candy.wrap(ejectAt, ejectDir, AMMO_RULES[ammo]?.wrapper, this.combat.ai.world.floorAt(ejectAt.x, ejectAt.z).y);
  }
  setWeapon(weapon, duration) { this.combat.player.model.setWeapon(weapon?.model || null, duration); }
  setOffhand(weapon) { this.combat.player.model.setOffhand?.(weapon?.model || null); }
  updateStowed(active = this.combat.active?.instance.id, offhand = this.combat.offhand?.instance.id, fists = this.combat.fists) {
    const held = this.combat.weapons.get(active)?.model, other = this.combat.weapons.get(offhand)?.model;
    const list = this.stowed;
    list.length = 0;
    let pistols = 0, longGuns = 0;
    for (const slot of GUN_SLOTS) {
      const item = this.combat.session.equipment[slot], weapon = item && this.combat.weapons.get(item.id);
      if (!weapon || weapon.model === held || weapon.model === other) continue;
      // A hip holster ("hip", or "hipUp" worn upright): right first, then left.
      const holster = weaponTraits(weapon.instance.kind).holster;
      const entry = this.stowedSlots[list.length];
      entry.model = weapon.model;
      if (holster.startsWith("hip")) entry.place = holster + (pistols++ ? "L" : "R");
      else if (holster === "back") entry.place = longGuns++ ? "back2" : "back";
      else entry.place = holster;
      list.push(entry);
    }
    this.combat.player.model.setStowed?.(list);
    // V held with a melee weapon in its slot: that weapon in the right hand.
    this.updateMelee(this, this.combat.player.model, fists && this.combat.session.equipment[MELEE_SLOT]?.kind);
  }
  updateMelee(holder, model, kind) {
    const def = MELEE_WEAPONS[kind];
    if (holder.meleeKind !== kind) {
      model.setHandItem?.(null);
      if (holder.melee) releaseRuntimeObject(holder.melee);
      holder.meleeKind = kind;
      holder.melee = def ? acquireRuntimeObject(this.scene, meleePools.get(kind)) : null;
    }
    model.setHandItem?.(holder.melee, def?.visual.hand);
  }
  dispose() {
    for (const player of this.combat.ai?.players ?? [this.combat.player]) {
      const view = player.view;
      if (view?.items !== this) continue;
      if (view.charge) this.releaseCharge(view);
      if (view.bite) releaseRuntimeObject(view.bite);
      view.items = view.bite = null;
    }
    if (this.melee) releaseRuntimeObject(this.melee);
    this.melee = null;
  }
  equipment(value) { this.combat.player.model.setEquipment(value); }
}
