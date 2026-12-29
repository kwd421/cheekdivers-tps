import { holdPlacement } from "../../rules/simulation/weapon-pose.js";
import { handKickOverwritten } from "../../engine/render/actors/clip-layer.js";

// The actor owns the canonical weapon attachment, not its replaceable skin.
// Grip/support/muzzle remain the existing WeaponRuntime model's coordinates.
// The hold is the rules' numbers (weapon-pose.js holdPlacement).
export function createCharacterWeaponMount(torso, profile = null) {
  let current = null, offhand = null, posed = false, held = null;
  const placement = { position: [0, 0, 0], rotation: [0, 0, 0] };
  const hold = (weapon, rules = null) => {
    if (!rules) holdPlacement(placement, profile, weapon.kind, offhand ? (weapon === offhand ? "offhand" : "main") : null);
    const { position, rotation } = rules || placement;
    weapon.root.position.fromArray(position);
    weapon.root.rotation.set(rotation[0], rotation[1], rotation[2]);
    weapon.root.scale.set(1, 1, 1);
    weapon.root.updateMatrix();
    handKickOverwritten(weapon);
  };
  return {
    get current() { return current; },
    get offhand() { return offhand; },
    // The second pistol (akimbo) in the left hand, or null.
    setOffhand(weapon) {
      offhand?.root.removeFromParent();
      offhand = weapon;
      if (weapon) {
        torso.add(weapon.root);
        hold(weapon);
      }
      if (current) hold(current);
    },
    // Put the weapon in its hold now (the ease back from a carried pose).
    hold(weapon = current, rules = null) { if (weapon) hold(weapon, rules); },
    setWeapon(weapon) {
      current?.root.removeFromParent();
      current = weapon;
      posed = false;
      if (weapon) {
        torso.add(weapon.root);
        hold(weapon);
      }
    },
    // Roll poses (and a clip roll's hand follow, courier.js) move the weapon;
    // any other pose puts it back in the hold. Lying with the gun up (a dive's
    // gunUp 0..1, hit-pose.js proneBody) eases it from the roll's carry into
    // the rules' hold (weapon.rulesHold, the last weapon.update: view/combat/
    // weapon-events.js; else its home hold), where the rules fire from, so the
    // arms reach the gun where it is drawn.
    setPose(name, gunUp = 0) {
      if (!current) return;
      if (name !== "roll") {
        if (posed) hold(current);
        posed = false;
        return;
      }
      posed = true;
      current.root.position.set(0.12,0.42,0.12);
      current.root.rotation.set(-1.05,0,0.35);
      if (gunUp > 0) {
        const root = current.root, from = held ||= { p: root.position.clone(), q: root.quaternion.clone(), to: root.quaternion.clone() };
        from.p.copy(root.position); from.q.copy(root.quaternion);
        hold(current, current.rulesHold);
        root.position.lerpVectors(from.p, root.position, gunUp);
        from.to.copy(root.quaternion);
        root.quaternion.copy(from.q).slerp(from.to, gunUp);
      }
      current.root.updateMatrix();
      handKickOverwritten(current);
    },
    dispose() {
      // Player combat detaches its weapons before actor disposal. An enemy's
      // remaining attached weapon still belongs to that actor's lifetime.
      if (!current) return;
      const geometries=new Set(), materials=new Set();
      current.root.traverse(object => {
        if (object.geometry && !object.geometry.userData.shared) geometries.add(object.geometry);
        for (const material of Array.isArray(object.material) ? object.material : [object.material])
          if (material && !material.userData.shared) materials.add(material);
      });
      current.root.removeFromParent();
      current = null;
      for (const geometry of geometries) geometry.dispose();
      for (const material of materials) material.dispose();
    },
  };
}
