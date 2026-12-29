import { courierAppearanceInputs } from "../../content/actors/courier-appearance-inputs.js";
import * as THREE from "three";
import { material } from "../../engine/world/materials.js";
import { createCourierPose } from "./courier-pose.js";
import { RigidVisualCache } from "../../engine/core/rigid-visual-cache.js";
import { celShade } from "./sd-toon.js";
import { createHelmet, createCarrier, createBackpack, cord } from "./wearables.js";

// 16x12: an enemy is ~150 px tall; 24x16 doubled its triangles for no visible gain.
const sphereGeometry = new THREE.SphereGeometry(1, 16, 12);
sphereGeometry.userData.shared = true;
const rigidVisuals = new RigidVisualCache();
const colorKey = value => { const c=new THREE.Color(value);return `${c.r},${c.g},${c.b}`; };
function ellipsoid(parent, pos, scale, color) {
  const m = new THREE.Mesh(sphereGeometry, material(color));
  m.position.set(...pos);
  m.scale.set(...scale);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}
function segment(parent, radius, color) {
  const m = ellipsoid(parent, [0, 0, 0], [radius, 1, radius], color);
  return { mesh: m, radius };
}
function webbedFoot(parent, color) {
  const g = new THREE.Group();
  parent.add(g);
  const shape = new THREE.Shape();
  const outline = [
    [-0.085, -0.1],
    [-0.14, 0.11],
    [-0.16, 0.27],
    [-0.07, 0.245],
    [0, 0.32],
    [0.075, 0.245],
    [0.16, 0.27],
    [0.135, 0.1],
    [0.085, -0.1],
  ];
  outline.forEach(([x, z], i) => (i ? shape.lineTo(x, z) : shape.moveTo(x, z)));
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.045,
    bevelEnabled: true,
    bevelSize: 0.015,
    bevelThickness: 0.014,
    bevelSegments: 2,
  });
  geo.rotateX(Math.PI / 2);
  const web = new THREE.Mesh(geo, material(color));
  web.position.y = 0.074;
  web.castShadow = true;
  web.receiveShadow = true;
  g.add(web);
  ellipsoid(g, [0, 0.11, 0], [0.083, 0.1, 0.13], color);
  for (const x of [-0.11, 0, 0.11])
    cord(
      g,
      [
        [x * 0.4, 0.092, 0.045],
        [x * 0.8, 0.088, 0.15],
        [x, 0.079, x === 0 ? 0.29 : 0.245],
      ],
      0.008,
      "#bb7938",
    );
  return g;
}
export function createCourierAppearance({ root, rig, options = {} }) {
  const {
    plumage = "#e7e5ce", beak = "#d69846", helmet = true, vest = true,
    backpack = true, gearColor = "#3c6261", optimize = false, diagnostics = false,
    mergeVisuals,
  } = courierAppearanceInputs(options);
  const { torso, head } = rig;
  const setupStart = diagnostics ? performance.now() : 0;
  const parents = [root, torso, head];
  const existing = new Set(parents.flatMap(parent => parent.children));
  ellipsoid(torso, [0, 0.32, 0], [0.445, 0.61, 0.35], plumage);
  ellipsoid(torso, [0, 0.21, 0.245], [0.32, 0.39, 0.14], "#f1ecd7");
  ellipsoid(torso, [0, -0.1, -0.29], [0.25, 0.16, 0.21], plumage);
  ellipsoid(head, [0, 0, 0], [0.383, 0.395, 0.355], plumage);
  for (const side of [-1, 1]) {
    const eye = ellipsoid(
      head,
      [side * 0.227, 0.035, 0.288],
      [0.062, 0.071, 0.038],
      "#172e37",
    );
    eye.rotation.y = side * 0.43;
    ellipsoid(
      head,
      [side * 0.211, 0.059, 0.318],
      [0.014, 0.016, 0.009],
      "#f5f4dc",
    );
  }
  ellipsoid(head, [0, -0.102, 0.391], [0.187, 0.073, 0.182], beak);
  ellipsoid(head, [0, -0.155, 0.385], [0.177, 0.039, 0.16], "#c38b42");
  ellipsoid(head, [0, -0.133, 0.491], [0.163, 0.009, 0.062], "#96683b");
  for (const side of [-1, 1])
    ellipsoid(
      head,
      [side * 0.075, -0.041, 0.426],
      [0.013, 0.006, 0.015],
      "#987139",
    );
  const gearStart = diagnostics ? performance.now() : 0;
  // Gear retains its own visibility and attachment after the body is merged.
  const gear = {
    helmet: createHelmet(head, gearColor, optimize, mergeVisuals),
    vest: createCarrier(torso, gearColor, optimize, mergeVisuals),
    backpack: createBackpack(torso, "#ae9970", optimize),
  };
  const gearEnd = diagnostics ? performance.now() : 0;
  gear.helmet.visible = helmet;
  gear.vest.visible = vest;
  gear.backpack.visible = backpack;
  const arms = [],
    legs = [];
  for (const side of [-1, 1]) {
    const armRoot = new THREE.Group();
    torso.add(armRoot);
    const upper = segment(armRoot, 0.105, plumage),
      lower = segment(armRoot, 0.092, plumage),
      hand = new THREE.Group();
    armRoot.add(hand);
    ellipsoid(hand, [0, 0, 0], [0.125, 0.155, 0.09], plumage);
    for (let i = 0; i < 3; i++)
      ellipsoid(
        hand,
        [(i - 1) * 0.047, -0.092, 0.024],
        [0.034, 0.072, 0.057],
        plumage,
      );
    for (const offset of [-0.04, 0.03])
      cord(
        hand,
        [
          [offset, 0.045, 0.077],
          [offset - 0.008, -0.015, 0.085],
          [offset - 0.015, -0.075, 0.075],
        ],
        0.004,
        "#c9cbb7",
      );
    arms.push({ side, upper, lower, hand });
    const thigh = segment(root, 0.077, beak),
      shin = segment(root, 0.058, beak),
      knee = ellipsoid(root, [0, 0, 0], [0.079, 0.082, 0.079], beak),
      foot = webbedFoot(root, beak);
    legs.push({ side, thigh, shin, knee, foot });
  }
  celShade(root);
  let ownedRoots = parents.flatMap(parent => parent.children.filter(child => !existing.has(child)));
  const setPose = createCourierPose({ torso, arms, legs });
  const setupProfile = diagnostics ? {
    wearableMs:gearEnd-gearStart,
    otherModelMs:performance.now()-setupStart-(gearEnd-gearStart),
    batchMs:0,
  } : null;
  return {
    arms, legs, gear, setPose, setupProfile,
    // Enemies skip limb posing while hidden: the pose reads torso but never
    // writes it, so hit, muzzle and gear anchors stay live (S2). Visual matrix
    // flushing is deferred. The built-in duck's logical anchors need no body/gear walk.
    supportsVisualCulling: Boolean(optimize),
    deferVisualMatrixFlush: Boolean(optimize),
    narrowDuckLogicalMatrixRefresh: Boolean(optimize),
    setEquipment(values) {
      for (const key of ["helmet", "vest", "backpack"])
        if (key in values) gear[key].visible = Boolean(values[key]);
    },
    finalize() {
      const start = diagnostics ? performance.now() : 0;
      if (optimize) {
        const plumageKey=colorKey(plumage),beakKey=colorKey(beak);
        for (const arm of arms) rigidVisuals.compile(arm.hand,`hand:${plumageKey}`,undefined,mergeVisuals);
        for (const leg of legs) rigidVisuals.compile(leg.foot,`foot:${beakKey}`,undefined,mergeVisuals);
        rigidVisuals.compile(head,`head:${plumageKey}:${beakKey}`,new Set([gear.helmet]),mergeVisuals);
      }
      ownedRoots = parents.flatMap(parent => parent.children.filter(child => !existing.has(child)));
      if (setupProfile) setupProfile.batchMs = performance.now()-start;
    },
    dispose() {
      const geometries = new Set(), materials = new Set(), skeletons = new Set();
      // The head batch replaces its visual children during finalize. Refresh
      // owned visual roots there via the same fixed actor parents, not a weapon walk.
      for (const visual of ownedRoots) {
        visual.traverse(object => {
          // The merged rig's skeleton is this actor's own; its bone texture is GPU memory.
          if (object.isSkinnedMesh) skeletons.add(object.skeleton);
          if (object.geometry && !object.geometry.userData.shared) geometries.add(object.geometry);
          for (const material of Array.isArray(object.material) ? object.material : [object.material])
            if (material && !material.userData.shared) materials.add(material);
        });
        visual.removeFromParent();
      }
      for (const geometry of geometries) geometry.dispose();
      for (const material of materials) material.dispose();
      for (const skeleton of skeletons) skeleton.dispose();
    },
  };
}
