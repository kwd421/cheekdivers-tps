import * as THREE from "three";
import { meleeTells } from "../fx/melee-tell.js";
import { acquireRuntimeObject, releaseRuntimeObject } from "../core/runtime-objects.js";
import { barrelGlows } from "../fx/barrel-glow.js";
import { WindupTells } from "./windup-tell.js";
import { rulesOf } from "../../content/games/rules-of.js";

// Melee effects:
// - over an enemy's windup (enemy.meleeWindup 0..1 from EnemyFire) a red
//   star flashes at its chest (fx/melee-tell.js), and at its gun's muzzle
//   while a heavy shot is prepared (enemy.aimTell over 0 to 1, rangeAttack `tell`);
//   and over a call for help's windup (enemy.signalWindup) at its chest: a
//   game's rules `warningStars` list which of "blow", "shot", "alarm" it
//   shows (STARS when left out; the Helldivers games only "alarm", user
//   2026-12-17: the other windups stay as time and pose);
// - a heavy gun's barrel heating over its windup instead (rangeAttack `glow`,
//   fx/barrel-glow.js), on the barrel in the world, in any game;
// - a windup shown by the unit itself (rangeAttack `windupTell`,
//   windup-tell.js: the air drone's ram), in any game.
const STARS = Object.freeze(["blow", "shot"]);
export class MeleeCues {
  constructor(combat) {
    this.combat = combat;
    this.scene = combat.view.render.scene;
    this.frame = 0;
    this.warnings = new Map();
    this.glows = new Map();
    this.aim = new THREE.Vector3();
    this.tells = new WindupTells();
  }
  update(dt) {
    const frame = ++this.frame, stars = rulesOf(this.combat.ai.map).warningStars ?? STARS;
    for (const enemy of this.combat.ai.enemies) {
      const muzzle = enemy.alive && enemy.aimTell > 0 && this.combat.enemyFire.byId.get(enemy.id)?.visual.muzzle;
      const { glow, tell } = enemy.profile.rangeAttack ?? {};
      if (muzzle && glow) this.heat(enemy, muzzle, glow, frame);
      const aiming = tell && stars.includes("shot") && muzzle, blow = enemy.meleeWinding && stars.includes("blow");
      const alarm = !blow && enemy.signalWindup > 0 && stars.includes("alarm");
      if (!enemy.alive || !(blow || aiming || alarm) || !enemy.root.visible) continue;
      let root = this.warnings.get(enemy);
      if (!root) {
        root = acquireRuntimeObject(this.scene, meleeTells);
        if (!root) continue;
        this.scene.add(root);
        this.warnings.set(enemy, root);
      }
      root.userData.frame = frame;
      const from = blow || alarm ? enemy.model.rig.torso : aiming;
      from.updateWorldMatrix(true, false);
      const at = this.aim.setFromMatrixPosition(from.matrixWorld);
      if (from !== aiming) at.y += 0.25;
      root.userData.tell.update(at, (blow ? enemy.meleeWindup : alarm ? enemy.signalWindup : enemy.aimTell) ?? 0);
    }
    for (const marks of [this.warnings, this.glows]) for (const [enemy, root] of marks) if (root.userData.frame !== frame) {
      releaseRuntimeObject(root);
      marks.delete(enemy);
    }
    this.tells.update(dt, this.combat.ai.enemies);
  }
  // The barrel glow `name` on the gun whose muzzle point is `muzzle`, at the windup's share.
  heat(enemy, muzzle, name, frame) {
    let root = this.glows.get(enemy);
    if (root?.parent !== muzzle) {
      if (root) releaseRuntimeObject(root);
      root = acquireRuntimeObject(this.scene, barrelGlows);
      this.glows.delete(enemy);
      if (!root) return;
      muzzle.add(root);
      this.glows.set(enemy, root);
    }
    root.userData.frame = frame;
    root.userData.glow.update(name, enemy.aimTell);
  }
  remove(enemy) {
    this.tells.remove(enemy);
    for (const marks of [this.warnings, this.glows]) {
      const root = marks.get(enemy);
      if (root) releaseRuntimeObject(root);
      marks.delete(enemy);
    }
  }
  dispose() {
    for (const marks of [this.warnings, this.glows]) {
      for (const root of marks.values()) releaseRuntimeObject(root);
      marks.clear();
    }
  }
}
