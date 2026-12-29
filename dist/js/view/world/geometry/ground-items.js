import * as THREE from "three";
import { ITEMS } from "../../../content/inventory/items.js";
import { itemArt, itemIcon } from "../../../ui/inventory/icons.js";
import { createWeaponModel, createMeleeModel, selectWeaponAttachments, showWeaponVariants, WEAPON_VISUALS } from "../../actors/weapon-models.js";
import { createHelmet, createCarrier, createBackpack } from "../../actors/wearables.js";
import { acquireRuntimeObject, defineRuntimeObject, runtimeObjectsPrepared } from "../../core/runtime-objects.js";
import { prepareStaticShadow } from "../../../engine/core/shadow-cache.js";
import { celShade } from "../../actors/sd-toon.js";
import { prepareBlockers } from "../../game/occlusion-stencil.js";
import { cardArtwork } from "../../core/generated-artwork.js";
import { gearReserve } from "../../actors/weapon-model-rules.js";

// An item lying loose on the floor: a drop that holds one item shows that
// item instead of the bag crate. A kind listed here has its own model; a gun
// or a helmet/vest/pack lies as the model it wears; anything else is its
// inventory icon on a flat card.
// holtzman: the field's belt emitter, a dark puck with a glowing cyan ring
// (the icon's colour, inventory/icons.js) on a strap.
const casing = new THREE.MeshStandardMaterial({ color: "#3a4146", roughness: 0.55, metalness: 0.4 });
const strapMaterial = new THREE.MeshStandardMaterial({ color: "#2a2622", roughness: 0.9 });
const glow = new THREE.MeshBasicMaterial({ color: "#7ee0ea", toneMapped: false });
for (const m of [casing, strapMaterial, glow]) m.userData.shared = true;
const puck = new THREE.CylinderGeometry(0.13, 0.15, 0.06, 24);
const ring = new THREE.TorusGeometry(0.085, 0.014, 8, 28).rotateX(Math.PI / 2);
const strap = new THREE.BoxGeometry(0.62, 0.012, 0.07);

for (const geometry of [puck, ring, strap]) geometry.userData.shared = true;

const MODELS = {
  holtzman: defineRuntimeObject(16, () => {
    const g = new THREE.Group();
    // Lifted like the icon card: dirt paths are drawn over the floor query
    // and buried the 1 cm strap.
    g.position.y = 0.04;
    g.userData.holtzman = true;
    const belt = new THREE.Mesh(strap, strapMaterial);
    belt.position.y = 0.006;
    belt.rotation.y = 0.5;
    const body = new THREE.Mesh(puck, casing);
    body.position.y = 0.03;
    const light = new THREE.Mesh(ring, glow);
    light.position.y = 0.062;
    for (const part of [belt, body]) part.castShadow = part.receiveShadow = true;
    g.add(belt, body, light);
    celShade(g);
    prepareStaticShadow(g);
    return g;
  }, { prepared: prepareBlockers }),
};

const cards = new Map(), cardPages = new Map();
const PICTURE_WAIT = 8000; // ms: loading goes on without a picture the server never answers for
// The item's picture, or null: a card then shows no picture. A picture file is
// loaded by itself: an SVG read as an image (the drawn icons) loads no file
// named inside it.
async function itemImage(kind) {
  const image = new Image(), svg = itemIcon(kind).replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" ');
  image.src = itemArt(kind) ?? "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  let late;
  try {
    await Promise.race([image.decode(), new Promise((_, reject) => { late = setTimeout(reject, PICTURE_WAIT, new Error("no answer")); })]);
    return image;
  } catch (error) {
    console.warn("[REEDLINE ITEM CARD]", kind, error);
    return null;
  } finally {
    clearTimeout(late);
  }
}
// A light slate cell with the icon on it: the bare icon is too faint on the ground.
function paintCard(ctx, image, drawn) {
  ctx.beginPath();
  ctx.roundRect(4, 4, 120, 120, 16);
  ctx.fillStyle = "#446378";
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = "#7494a8";
  ctx.stroke();
  if (!image) return;
  const fit = 100 / Math.max(image.naturalWidth, image.naturalHeight), w = image.naturalWidth * fit, h = image.naturalHeight * fit;
  ctx.imageSmoothingQuality = "high";
  if (drawn) ctx.filter = "brightness(1.25)"; // thin lines, made for the bag's dark cell
  ctx.drawImage(image, 64 - w / 2, 64 - h / 2, w, h);
}
function iconCard(kind) {
  let card = cards.get(kind);
  if (!card) {
    const tile = cardArtwork.reserve(128, 128), texture = tile.view(),
      material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, side: THREE.DoubleSide });
    texture.userData.shared = material.userData.shared = true;
    card = { material, tile, painted: itemImage(kind).then(image => tile.paint(ctx => paintCard(ctx, image, !itemArt(kind)), texture)) };
    cards.set(kind, card);
    const page = tile.page.texture;
    if (!cardPages.has(page)) cardPages.set(page, card);
  }
  return card;
}
const wearableFactories = { helmet: createHelmet, vest: createCarrier, backpack: createBackpack };
const cardGeometry = new THREE.PlaneGeometry(0.45, 0.45);
cardGeometry.userData.shared = true;
const fallbackCard = "bandage";
const cardsPool = defineRuntimeObject(128, () => {
  // Keep the matching item card ready even when all of its model slots are taken.
  if (cards.size === 0) for (const kind in ITEMS) iconCard(kind);
  const root = new THREE.Group();
  root.cardSlots = new Map();
  for (const [page, { material }] of cardPages) {
    const mesh = new THREE.Mesh(cardGeometry, material);
    mesh.rotation.set(-Math.PI / 2, 0, Math.PI / 4);
    mesh.position.y = 0.05;
    mesh.visible = false;
    mesh.userData.liesFlat = true; // no see-through copy per kind: every card stays in one batch
    root.add(mesh);
    root.cardSlots.set(page, mesh);
  }
  return root;
}, { prepared: () => Promise.all([...cards.values()].map(card => card.painted)) });

const bounds = new THREE.Box3(), center = new THREE.Vector3();
const FLOOR_GUN = [0, 0, Math.PI / 2];
const modelPools = new Map();
for (const [kind, def] of Object.entries(ITEMS)) {
  if (def.category !== "weapon" && def.category !== "melee" && !wearableFactories[def.slot]) continue;
  modelPools.set(kind, defineRuntimeObject(gearReserve(kind, 6), () => buildGroundModel(kind), { dispose: disposeGroundItem, prepared: prepareBlockers }));
}

function buildGroundModel(kind) {
  const def = ITEMS[kind];
  const g = new THREE.Group();
  let model;
  if (def?.category === "weapon") {
    g.weaponModel = createWeaponModel(kind, undefined, true);
    model = g.weaponModel.root;
    model.rotation.set(...(WEAPON_VISUALS[kind]?.ground || FLOOR_GUN));
  } else if (def?.category === "melee") {
    // Flat on its side (the blade's plane on the floor).
    model = createMeleeModel(kind);
    model.rotation.set(0, 0, Math.PI / 2);
  } else {
    const wearable = wearableFactories[def?.slot];
    if (wearable) {
      model = wearable(g);
      model.scale.setScalar(0.65);
      if (def.slot !== "helmet") model.rotation.x = Math.PI / 2;
    }
  }
  if (model) {
    g.add(model);
    model.traverse(o => {
      if (o.isMesh) o.castShadow = o.receiveShadow = true;
    });
    g.groundModel = model;
  }
  prepareStaticShadow(g);
  return g;
}

export function disposeGroundItem(root) {
  showWeaponVariants(root.weaponModel);
  root.removeFromParent();
  root.traverse(o => {
    if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose();
    if (o.material && !o.material.userData?.shared) o.material.dispose();
  });
}

export function groundItem(parent, x, y, z, item) {
  const { kind } = item, special = MODELS[kind], model = modelPools.get(kind), ready = runtimeObjectsPrepared(parent);
  let root = acquireRuntimeObject(parent, special ?? model ?? cardsPool);
  if (!root && !ready) root = special ? special.build() : model ? model.build() : cardsPool.build();
  if (!root) root = acquireRuntimeObject(parent, cardsPool);
  if (!root) return null;
  if (root.groundModel) {
    if (root.weaponModel) selectWeaponAttachments(root.weaponModel, item.parts);
    const prop = root.groundModel;
    root.position.set(0, 0, 0);
    prop.position.set(0, 0, 0);
    bounds.setFromObject(prop).getCenter(center);
    prop.position.set(-center.x, 0.01 - bounds.min.y, -center.z);
  } else if (root.cardSlots) {
    const { material, tile } = cards.get(kind) || cards.get(fallbackCard);
    if (root.activeCard) root.activeCard.visible = false;
    const mesh = root.cardSlots.get(tile.page.texture);
    mesh.material = material;
    mesh.visible = true;
    root.activeCard = mesh;
  }
  root.position.set(x, root.userData.holtzman ? y + 0.04 : y, z);
  root.visible = true;
  parent.add(root);
  return root;
}
