import { AimWarning } from "./aim-warning.js";
import * as THREE from "three";
import { createWeaponModel } from "../actors/weapon-models.js";
import { WEAPONS } from "../../content/weapons.js";
import { createGunFlash } from "../fx/muzzle-flashes.js";
import { RigidVisualCache } from "../../engine/core/rigid-visual-cache.js";
const weaponVisuals = new RigidVisualCache(16);
function updateFlash(flash, age) {
  if (flash && (flash.root.visible || age < flash.life)) flash.show(age);
}
export class EnemyFireView {
  constructor(camera) { this.camera = camera; this.muzzle = new THREE.Vector3(); }
  create(enemy, kind, melee, setup) {
      const fixed = kind && !melee && enemy.model.fixedMuzzles;
      const modelStart=setup?performance.now():0;
      const weaponLook = enemy.profile?.weaponLook;
      const model = !kind || melee || fixed ? null : createWeaponModel(kind, undefined, false, { weaponLook });
      if (setup && model) {
        setup.modelMs+=performance.now()-modelStart;
        setup.count++;setup.byKind[kind]=(setup.byKind[kind]||0)+1;
      }
      if (model) enemy.model.setWeapon(model);
      const muzzles = fixed || (model ? [model.muzzle] : []);
      const flashes = WEAPONS[kind]?.rules.muzzleFlash === false ? [] : muzzles.map((muzzle, index) => {
        const flash = createGunFlash(model?.size, WEAPONS[kind]?.visual.flashScale);
        if (fixed) enemy.model.setFixedFlash(index, flash);
        else muzzle.add(flash.root);
        return flash;
      });
      if (model) {
        const batchStart=setup?performance.now():0;
        weaponVisuals.compile(
          model.root,
          `npc-weapon-fixed-colors-v1:${kind}:${weaponLook ?? ""}`,
          new Set([
            model.modelSlot,
            model.slide,
            model.pump,
            model.magazine,
            model.muzzle,
            model.attachmentGroup,
          ]),
          true,
        );
        if (setup) setup.batchMs+=performance.now()-batchStart;
      }
    return { model, muzzle: muzzles[0], flashes };
  }
  warning(record) { record.visual.warning = new AimWarning(record.enemy); }
  hasModel(record) { return Boolean(record.visual.model); }
  flash(record, age, index) {
    const flashes = record.visual.flashes;
    if (!flashes?.length) return;
    if (index === undefined && flashes.length > 1) {
      for (const flash of flashes) updateFlash(flash, age);
    } else updateFlash(flashes[index ?? 0], age);
  }
  hideWarning(record) { record.visual.warning?.hide(); }
  disposeWarning(record) {
    if (record.enemy.view?.pooled) record.visual.warning?.hide();
    else record.visual.warning?.dispose();
  }
  showWarning(record, ai, progress) {
    if (!record.visual.warning || !record.visual.muzzle) return;
    const origin = record.visual.muzzle.getWorldPosition(this.muzzle);
    record.visual.warning.show(origin, record.target, ai.sight, ai.playerVision, progress);
  }

}
