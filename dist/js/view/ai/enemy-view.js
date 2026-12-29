import { copyHitPose } from "../../rules/simulation/hit-pose.js";
import { actorFrame } from "../game/actor-snapshot.js";
import { ENEMY_APPEARANCES, ENEMY_APPEARANCE } from "../actors/appearances.js";
import { PACK } from "../../content/pack.js";
import { createNameLabel } from "../../engine/ui/actors/name-label.js";
import { createCourier } from "../actors/courier.js";
import { enemyWeaponKind } from "../../rules/ai/archetypes.js";
import { ITEMS } from "../../content/inventory/items.js";
import { armorColor } from "../../content/inventory/items-gear.js";

// Enemy appearance and its immediate scene/pose bindings. Enemies without a
// skin of their own are the 3D elf soldiers (user, 2026-11-08); Komi stays
// a 2D cut-out.

export class EnemyView {
  // floor(x, z): the world ground's height, for the feet (optional; courier.js setFloor).
  constructor(scene, appearanceFactory, floor = null) {
    this.scene = scene; this.appearanceFactory = appearanceFactory; this.floor = floor;
    this.eventPose = {};
  }
  appearance(profile) {
    return ENEMY_APPEARANCES[profile.appearance] ||
      (this.appearanceFactory ? { appearanceFactory: this.appearanceFactory, bodyProfile: this.appearanceFactory.actorProfile } : ENEMY_APPEARANCE);
  }
  create(enemy, index, diagnostics, pooled = null) {
    const { route, profile } = enemy;
    const modelStart = diagnostics ? performance.now() : 0;
    const transform = enemy.motion.transform;
    this.pooled = pooled;
    this.model = this.pooled?.model ?? this.buildModel(route, profile, index, {
      transform, pose: copyHitPose(enemy.pose), diagnostics,
    });
    if (pooled) {
      this.model.transform = transform;
      this.model.resetSpawn(transform);
    }
    if (this.floor) this.model.setFloor(this.floor);
    const modelMs = diagnostics ? performance.now() - modelStart : 0;
    enemy.model = this.model;
    enemy.root = this.root = this.model.root;
    this.model.hitPose = enemy.hitPose;
    return modelMs;
  }
  buildModel(route, profile, index, options = {}) {
    const appearance = this.appearance(profile);
    return createCourier({
      ...profile,
      ...options,
      appearanceFactory: appearance.appearanceFactory,
      bodyProfile: appearance.bodyProfile,
      appearanceContext:{id:route.id,role:route.role,index,skin:profile.appearance,weapon:enemyWeaponKind(profile, route),named:!!profile.named},
      helmet: !!profile.helmetKind,
      vest: !!profile.vestKind,
      backpack: !!profile.named,
      optimize: true,
    });
  }
  equipment(enemy) {
    this.model.setEquipment({
      vest: !!enemy.gear.vest,
      helmet: !!enemy.gear.helmet,
      backpack: !!enemy.profile.named,
      // Skins that tint armour by rank (the scarecrow) read these.
      vestColor: armorColor(ITEMS[enemy.gear.vest?.kind]),
      helmetColor: armorColor(ITEMS[enemy.gear.helmet?.kind]),
    });
    enemy.root = this.model.root;
  }
  labels(enemy) {
    if (enemy.profile.bare) return;
    if (enemy.profile.dpsReset) {
      // Under its feet (damage numbers rise over the head), drawn over the
      // floor: the DPS, and under it the damage dealt.
      const options = { height: 0.15, depthTest: false, scene: this.scene };
      enemy.nameLabel = createNameLabel("DPS 0.0", { ...options, reserve: "DPS 000000000000.0" });
      enemy.totalLabel = createNameLabel("누적 0.0", { ...options, row: 1, reserve: "누적 000000000000.0" });
      enemy.root.add(enemy.nameLabel, enemy.totalLabel);
    } else if (PACK.labels) {
      enemy.nameLabel = createNameLabel(enemy.profile.name, { scene: this.scene,
        color: enemy.profile.named ? "#ffcf7a" : "#fff6d8" });
      enemy.root.add(enemy.nameLabel);
    }
  }
  register(enemy) {
    enemy.root.visible = Boolean(enemy.visibleToPlayer);
    enemy.model.setVisualActive(enemy.root.visible);
    this.scene.add(enemy.root);
  }
  mirrorYaw(yaw) { this.root.rotation.y = yaw; }
  mirror(position) { const v = this.root.position; v.x = position.x; v.y = position.y; v.z = position.z; }
  // Knocked down (rules/ai/enemy/knock.js): share (0..1) of the way into
  // the fallen pose, rolled over and resting on the floor; 0 stands it up.
  lie(enemy) {
    const root = this.root;
    // A ragdoll lays the body down itself (view/actors/chibi-ragdoll.js).
    if (this.model?.ragdolled()) { root.rotation.z = 0; return; }
    const t = actorFrame(enemy).transform;
    root.rotation.z = t.rotation.z;
    root.position.y = t.position.y;
  }
  pose(enemy, name, phase, motion) {
    if (enemy.profile?.thirdPerson) {
      motion.signalWindup = enemy.signaling ? enemy.signalWindup : 0;
      motion.moveSpeed = enemy.actualMovementSpeed;
    }
    this.model?.setPose(name, phase, motion);
  }
  dps(enemy, dps = enemy.dps) {
    if (!enemy.nameLabel) return;
    const peak = Math.round(dps.peak * 10), total = Math.round(dps.total * 10);
    if (enemy.view.peakLabelValue !== peak) {
      enemy.view.peakLabelValue = peak;
      enemy.nameLabel.userData.setText(`DPS ${dps.peak.toFixed(1)}`);
    }
    if (enemy.view.totalLabelValue !== total) {
      enemy.view.totalLabelValue = total;
      enemy.totalLabel.userData.setText(`누적 ${dps.total.toFixed(1)}`);
    }
  }
  dispose(enemy) {
    enemy.nameLabel?.userData.dispose();
    enemy.totalLabel?.userData.dispose();
    this.model?.dispose();
  }
}
