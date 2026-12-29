import { releaseRuntimeObject } from "../../view/core/runtime-objects.js";
import { groundItem } from "../../view/world/geometry.js";
import { disposeGroundItem } from "../../view/world/geometry/ground-items.js";

export class RaidInventoryView {
  constructor(mode, session) {
    Object.assign(this, { mode, session });
    this.drops = new Map();
    this.lootBlockers = new WeakSet();
  }
  registerLootBlockers(root) {
    if (!root?.isObject3D || this.lootBlockers.has(root)) return;
    this.mode.reveal.registerBlockers(root);
    this.lootBlockers.add(root);
  }
  unregisterLootBlockers(root) {
    if (this.lootBlockers.delete(root)) this.mode.reveal.unregisterBlockers(root);
  }
  updateVisuals() {
    const { mode, session } = this;
    if (session.raid && session.raid.dropRevision !== this.dropRevision) this.syncDroppedVisuals();
    for (const mesh of this.drops.values()) {
      const id = mesh.userData.dropId;
      if (!session.raid?.containers[id]?.grid.entries.length) {
        this.dropVisual(mesh);
        this.drops.delete(id);
      } else mesh.visible = mode.visibility.isRoomVisible(mesh.position);
    }
    for (const record of mode.combat.enemyFire.records) {
      if (record.enemy.alive) continue;
      // A fallen body and its remaining weapon are ordinary depth blockers,
      // even when the camera readability draw reveals the player's body.
      this.registerLootBlockers(record.enemy.root);
    }
  }
  syncDroppedVisuals() {
    const { mode, session } = this;
    if (!session.raid || (mode.player.dead && !session.raid.kit)) return;
    this.dropRevision = session.raid.dropRevision;
    const containers = session.raid.containers;
    for (const id in containers) {
      const c = containers[id];
      const only = c.kitSlot && c.grid?.entries[0]?.item;
      if (!only) continue;
      const current = this.drops.get(id);
      if (current) {
        if (current.userData.dropKind === only?.kind) continue;
        this.dropVisual(current);
        this.drops.delete(id);
      }
      const y = mode.query.floorAt(c.x, c.z).y;
      const bag = groundItem(mode.render.scene, c.x, y, c.z, only);
      if (!bag) continue;
      this.registerLootBlockers(bag);
      // It never moves: its shadow is drawn once into the sun's cache.
      mode.render.staticShadow?.hold(bag);
      bag.userData.dropId = id;
      bag.userData.dropKind = only?.kind;
      this.drops.set(id, bag);
    }
  }
  dispose() {
    for (const mesh of this.drops.values()) this.dropVisual(mesh);
  }
  dropVisual(mesh) {
    this.unregisterLootBlockers(mesh);
    this.mode.render.staticShadow?.releaseHeld(mesh);
    if (!releaseRuntimeObject(mesh)) disposeGroundItem(mesh);
  }
}
