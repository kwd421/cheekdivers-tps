import * as THREE from "three";
import { mesh } from "../actors/sd-toon.js";
import { defineRuntimeObject } from "../core/runtime-objects.js";
import { prepareBlockers } from "../game/occlusion-stencil.js";
import { enemyThrowableSlots } from "../../rules/ai/patrol-waves.js";
import { sentryShellSlots } from "../../rules/combat/support-sentries.js";
import { createMortarRound } from "./mortar-mascot.js";
import { rulesOf } from "../../content/games/rules-of.js";

// Thrown grenade models (user, 2026-11-07), code-built in the cel + ink look,
// drawn about three times the physics ball (BALL.radius 0.06) so they read
// from the 45° camera. Colours are sampled from the Trickcal icons: 폭발 머핀
// (assets/item-art/explosive-muffin.png) and 마리의 특제 폭탄 (Marie's skill
// icon, namu.wiki). Each model is centred on its own middle; VISUAL_LIFT
// raises it so its bottom, not the ball's, meets the floor.
export const VISUAL_LIFT = 0.1;
const MUFFIN = { liner: "#d29c70", pleat: "#984539", top: "#fba81d", crust: "#ea5e03", chip: "#a22e0e", glow: "#fef28e" };
const DYNAMITE = { stick: "#832127", cap: "#cd714e", rim: "#feca85", cord: "#c8ac7f", spark: "#fef28e" };
const glow = (color) => {
  const m = new THREE.MeshBasicMaterial({ color });
  m.userData.shared = true;
  return m;
};
const shared = (g) => ((g.userData.shared = true), g);

// Paper liner: a cone narrowing downwards, its wall pleated in 18 folds.
const liner = (() => {
  const g = new THREE.CylinderGeometry(0.15, 0.11, 0.15, 72, 1, false), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), r = Math.hypot(x, z);
    if (r < 1e-4) continue;
    const fold = 1 + 0.045 * Math.cos(Math.atan2(z, x) * 18);
    p.setXYZ(i, x * fold, p.getY(i), z * fold);
  }
  g.computeVertexNormals();
  return shared(g);
})();
// Baked top: a squashed, lumpy dome spilling over the liner's rim.
const dome = (() => {
  const g = new THREE.SphereGeometry(0.175, 28, 16, 0, Math.PI * 2, 0, Math.PI * 0.62), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(z, x);
    const lump = 1 + 0.06 * Math.sin(a * 5 + y * 30) * Math.cos(a * 3 - y * 22);
    p.setXYZ(i, x * lump, y * 0.72 * lump, z * lump);
  }
  g.computeVertexNormals();
  return shared(g);
})();
const chip = shared(new THREE.DodecahedronGeometry(0.022, 0));
const crack = shared(new THREE.SphereGeometry(1, 10, 6));
const muffinGlow = glow(MUFFIN.glow);

const makeMuffin = () => {
  const root = new THREE.Group();
  mesh(root, liner, MUFFIN.liner, { pos: [0, -0.06, 0] });
  // The darker pleat band at the liner's foot.
  mesh(root, liner, MUFFIN.pleat, { pos: [0, -0.125, 0], scale: [0.93, 0.15, 0.93], outline: false });
  mesh(root, dome, MUFFIN.top, { pos: [0, 0.01, 0] });
  // Burnt crust ring where the top meets the paper.
  mesh(root, dome, MUFFIN.crust, { pos: [0, 0.0, 0], scale: [1.04, 0.32, 1.04], outline: false });
  for (const [a, y, r] of [[0.3, 0.1, 0.12], [1.5, 0.12, 0.08], [2.6, 0.08, 0.13], [3.9, 0.11, 0.1], [5.1, 0.07, 0.14], [4.6, 0.13, 0.04]])
    mesh(root, chip, MUFFIN.chip, { pos: [Math.cos(a) * r, y, Math.sin(a) * r], rot: [a, a * 2, 0], outline: false });
  // Glowing cracks: the charge showing through the crust.
  for (const [a, y, r, len] of [[0.9, 0.11, 0.1, 0.045], [2.1, 0.12, 0.07, 0.035], [3.3, 0.09, 0.12, 0.05], [4.4, 0.12, 0.06, 0.03], [5.6, 0.1, 0.11, 0.04]]) {
    const c = new THREE.Mesh(crack, muffinGlow);
    c.position.set(Math.cos(a) * r, y, Math.sin(a) * r);
    c.scale.set(len, 0.008, 0.01);
    c.rotation.set(0, -a + 0.7, 0.25);
    root.add(c);
  }
  return root;
};

// Three red sticks bound by two cord wraps, a fuse curling from the middle
// stick's end with a spark at its tip.
const stick = shared(new THREE.CylinderGeometry(0.045, 0.045, 0.3, 20).rotateZ(Math.PI / 2));
const cap = shared(new THREE.CylinderGeometry(0.04, 0.04, 0.006, 20).rotateZ(Math.PI / 2));
const rim = shared(new THREE.TorusGeometry(0.043, 0.006, 6, 24).rotateY(Math.PI / 2));
const wrap = shared(new THREE.TorusGeometry(0.098, 0.009, 6, 32).rotateY(Math.PI / 2));
const fuse = shared(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
  new THREE.Vector3(0.15, 0.03, 0), new THREE.Vector3(0.2, 0.06, 0.01),
  new THREE.Vector3(0.22, 0.12, -0.02), new THREE.Vector3(0.2, 0.17, 0.0)]), 16, 0.007, 6));
const spark = shared(new THREE.IcosahedronGeometry(0.02, 0));
const dynamiteSpark = glow(DYNAMITE.spark);

const makeDynamite = () => {
  const root = new THREE.Group();
  for (const [y, z] of [[0.03, 0], [-0.045, 0.045], [-0.045, -0.045]]) {
    mesh(root, stick, DYNAMITE.stick, { pos: [0, y, z] });
    for (const x of [-0.152, 0.152]) {
      mesh(root, cap, DYNAMITE.cap, { pos: [x, y, z], outline: false });
      mesh(root, rim, DYNAMITE.rim, { pos: [x, y, z], outline: false });
    }
  }
  for (const x of [-0.08, 0.08]) mesh(root, wrap, DYNAMITE.cord, { pos: [x, -0.02, 0], scale: [1, 0.92, 1.02], outline: false });
  mesh(root, fuse, DYNAMITE.cord, { outline: false });
  const tip = new THREE.Mesh(spark, dynamiteSpark);
  tip.position.set(0.2, 0.17, 0);
  root.add(tip);
  return root;
};

// A support call's beacon (content/calls.js): a squat navy canister with a
// pink-red lens on top, Sion's colours (bullet, eye).
const BEACON = { body: "#2b2f4a", band: "#c9c3d6", lens: "#ff3a5c" };
const beaconBody = shared(new THREE.CylinderGeometry(0.075, 0.085, 0.17, 18));
const beaconBand = shared(new THREE.CylinderGeometry(0.088, 0.088, 0.03, 18));
const beaconLens = shared(new THREE.SphereGeometry(0.05, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2));
const beaconGlow = glow(BEACON.lens);
const makeBeacon = () => {
  const root = new THREE.Group();
  mesh(root, beaconBody, BEACON.body);
  mesh(root, beaconBand, BEACON.band, { pos: [0, -0.03, 0], outline: false });
  const lens = new THREE.Mesh(beaconLens, beaconGlow);
  lens.position.y = 0.085;
  root.add(lens);
  return root;
};

// Wrist-local seats. The fingers take the liner, the middle wrap or the
// beacon below the lens. Keep the projectile's actual scale on release.
export const handSeats = {
  blast: { position: [.033, .109, -.105], rotation: [-1.48, -.37, 1.18], scale: .74 },
  fire: { position: [.008, .092, -.071], rotation: [-.32, .28 - Math.PI, .08], scale: .88 },
  beacon: { position: [.018, .09, -.078], rotation: [-1.48, -.37, 1.18] },
  bite: { side: "L", position: [-.04, .108, -.089], rotation: [-.4, -.98, -.48], scale: .92 },
};

// The Q item has an inventory picture only. Reuse the round's soft caps,
// rings and cylinder, in the colours of assets/item-art/marshmallow.png.
export const biteModel = defineRuntimeObject(raid =>
  rulesOf(raid?.map).thirdPerson ? raid.players?.length || 1 : 0, () => {
  const root = new THREE.Group(), milk = "#fffdfd", orange = "#ff8a51";
  mesh(root, beaconBody, milk);
  for (const side of [-1, 1]) {
    mesh(root, crack, milk, { pos: [0, side * .082, 0], scale: [.078, .028, .078], outline: false });
    mesh(root, wrap, "#e9ddf3", { pos: [0, side * .038, 0], rot: [-.28, 0, 1.24], scale: [.64, .89, .84], outline: false });
  }
  mesh(root, cap, orange, { pos: [0, .014, .079], rot: [0, -Math.PI / 2, 0], outline: false });
  for (const width of [.009, .025])
    mesh(root, crack, milk, { pos: [0, .014, .083], scale: [width, .034 - width, .004], outline: false });
  return root;
}, { prepared: prepareBlockers });

// The holder, interpolation state and original beacon materials travel
// together. A timed-out beacon can char and crumple without affecting reuse.
function grenadePool(build, capacity, ballistic = false) {
  return defineRuntimeObject(capacity, () => {
    const model = build(), mesh = new THREE.Group(), parts = [];
    model.traverse(o => {
      if (!o.isMesh || o.userData.outline) return;
      o.castShadow = true;
      parts.push([o, o.material]);
    });
    mesh.add(model);
    mesh.userData.grenade = { mesh, model, parts, ballistic, dangerRadius: 0, fixedMark: false, mark: new THREE.Vector3(), age: 0, snap: 0,
      gripOffset: new THREE.Vector3(), gripTurn: new THREE.Quaternion(), gripScale: 1, release: 0,
      previous: { p: new THREE.Vector3(), q: new THREE.Quaternion() },
      current: { p: new THREE.Vector3(), q: new THREE.Quaternion() } };
    return mesh;
  }, {
    prepared(objects, raid) {
      if (ballistic || !rulesOf(raid?.map).thirdPerson) return;
      prepareBlockers(objects, raid);
      // A returned beacon keeps the prewarmed hand materials after charring.
      for (const mesh of objects)
        for (const part of mesh.userData.grenade.parts) part[1] = part[0].material;
    },
    reset(mesh) {
      const visual = mesh.userData.grenade;
      mesh.scale.setScalar(1);
      mesh.quaternion.identity();
      visual.model.scale.setScalar(1);
      visual.model.quaternion.identity();
      for (const [part, material] of visual.parts) part.material = material;
    },
  });
}

const MODELS = { blast: grenadePool(makeMuffin, raid => 8 + enemyThrowableSlots(rulesOf(raid?.map).patrolWaves)),
  fire: grenadePool(makeDynamite, 8), beacon: grenadePool(makeBeacon, 16),
  carrotShell: grenadePool(createMortarRound, raid => sentryShellSlots(raid?.map, true), true) };
export const grenadeModel = throwable => MODELS[throwable] || MODELS.blast;
