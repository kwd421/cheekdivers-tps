import { SCARECROW_HEAD_ANCHOR } from "../../content/actors/scarecrow-profile.js";
import { standingBody } from "../../content/combat/standing-body.js";
import { celShade } from "./sd-toon.js";
import * as THREE from "three";

// Hit by the shared standing body, Butter's (user 2026-11-06: one collider
// for ordinary bodies), for the cursor and bullets alike.
const SCARECROW_PROFILE = Object.freeze({
  headAnchor: SCARECROW_HEAD_ANCHOR,
  createHitVolumes(rig) { return standingBody(rig.torso.parent); },
});
// Built 1.94 m to the hat top; shown at Butter's 1.5 m.
const SIZE = 1.5 / 1.94;

// Training dummy skin for createCourier: a straw scarecrow on a post, with
// the hit volumes above (createScarecrowAppearance.actorProfile). Armour shows
// as a vest over the straw body and a cap in place of the hat, in its rank
// colour (setEquipment vestColor / helmetColor).
export function createScarecrowAppearance({ root: actor }) {
  const geometries = [], materials = [], root = new THREE.Group();
  root.scale.setScalar(SIZE);
  actor.add(root);
  const part = (geometry, color, x, y, z) => {
    const material = new THREE.MeshStandardMaterial({ color, roughness: 0.9 });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    geometries.push(geometry);
    materials.push(material);
    root.add(mesh);
    return mesh;
  };
  part(new THREE.CylinderGeometry(0.05, 0.06, 1.75, 8), "#6e5940", 0, 0.875, 0);
  part(new THREE.CylinderGeometry(0.04, 0.04, 1.3, 8), "#6e5940", 0, 1.32, 0).rotation.z = Math.PI / 2;
  part(new THREE.CylinderGeometry(0.2, 0.26, 0.62, 10), "#a8915e", 0, 1.12, 0);
  part(new THREE.SphereGeometry(0.19, 12, 10), "#c9b07a", 0, 1.62, 0);
  const hat = part(new THREE.ConeGeometry(0.3, 0.22, 12), "#d9b65a", 0, 1.83, 0);
  for (const side of [-1, 1])
    part(new THREE.ConeGeometry(0.07, 0.22, 6), "#d9b65a", side * 0.72, 1.32, 0).rotation.z = side * Math.PI / 2;
  celShade(root);
  const worn = (geometry, color, y) => {
    const mesh = part(geometry, color, 0, y, 0);
    celShade(mesh);
    return mesh;
  };
  return {
    setPose() {},
    setEquipment({ vest, helmet, vestColor, helmetColor }) {
      if (vest && vestColor) worn(new THREE.CylinderGeometry(0.24, 0.28, 0.42, 10), vestColor, 1.16);
      if (helmet && helmetColor) {
        worn(new THREE.SphereGeometry(0.215, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), helmetColor, 1.64);
        hat.visible = false;
      }
    },
    dispose() {
      for (const geometry of geometries) geometry.dispose();
      for (const material of materials) material.dispose();
    },
  };
}
createScarecrowAppearance.actorProfile = SCARECROW_PROFILE;
