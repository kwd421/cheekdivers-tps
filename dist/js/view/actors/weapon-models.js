import { meleeStrike } from "../../rules/simulation/melee.js";
import { contentText } from "../../content/pack.js";
import { compatiblePart, MOD_RULES } from "../../rules/combat/weapon-mods.js";
import { weaponAttachments } from "./weapon-model-rules.js";
import { weaponMuzzle, builtSize, mountSize, ENEMY_GUNS } from "../../content/actors/weapon-builder-rules.js";
import * as THREE from "three";
import { box } from "../../engine/world/geometry/primitives.js";
import { RigidVisualCache } from "../../engine/core/rigid-visual-cache.js";
import { edge, dark, tube, muzzle, profile } from "./weapon-model-parts.js";
import { WEAPON_BUILDERS, buildLongGun, buildModelGun, LONG_GUN_MOUNTS } from "./weapon-builders.js";
import { celShade } from "./sd-toon.js";
import { BASE_WEAPON_KINDS, WEAPONS, MELEE_WEAPONS, weaponFamily } from "../../content/weapons.js";
import { fillModelSlots } from "../../engine/world/model-slots.js";
import { attachOutlines } from "../../engine/render/actors/outline.js";
import { prepareHandKick } from "../../engine/render/actors/clip-layer.js";
import { prepareHold } from "./weapon-hold-poses.js";

// Four groups a gun kind (frame, slide, pump, magazine), each cached once.
const movingVisuals = new RigidVisualCache(64);
// Each gun's name and look, from its definition (content/weapons.js).
export const WEAPON_VISUALS = Object.fromEntries(BASE_WEAPON_KINDS.map((kind) =>
  [kind, { name: WEAPONS[kind].item.name, ...WEAPONS[kind].visual }]));
// A melee weapon's model (content/weapons.js MELEE_WEAPONS visual.model):
// its GLB in a slot, origin at the lower end of the handle.
export function createMeleeModel(kind) {
  const root = new THREE.Group(), slot = new THREE.Group();
  root.name = MELEE_WEAPONS[kind].item.name;
  root.userData.strike = meleeStrike(kind);
  slot.userData.modelSlot = { id: MELEE_WEAPONS[kind].visual.model };
  root.add(slot);
  fillModelSlots(slot);
  // Outlined here: the actor's outlines were attached when the raid began.
  attachOutlines(root);
  return root;
}
function compileVisuals(group, key, protectedObjects) {
  if (!movingVisuals.compile(group, key, protectedObjects, true, true)) movingVisuals.compile(group, key, protectedObjects);
}
// A tall cheek needs some clearance over the low rails. Keep a small
// open notch on that rail, in the same moving slot as the original mesh.
export function prepareWeaponSight(model) {
  if (!model.modelSlot || model.sight?.rail == null || model.sightMount) return;
  const { modelSlot: slot, sight: { aperture: [x, y, z], rail, finish = dark, trim = edge } } = model;
  const mount = new THREE.Group(), height = y - rail, length = Math.min(.141, height + .03);
  mount.position.set(x, y, z).sub(slot.position).divideScalar(slot.scale.x);
  mount.scale.setScalar(1 / slot.scale.x);
  slot.add(mount);
  const top = -.029, base = -height;
  // A sloping open bridge keeps the silhouette legible in profile.
  box(mount, 0, base, length * .47, .06, .022, length + .044, finish, .004);
  if (height > .07) {
    profile(mount, [[-.009, base], [.036, base], [.022, top], [.002, top]], .04, finish);
    profile(mount, [[length - .032, base], [length + .009, base],
      [length - .018, top], [length - .038, top]], .035, finish);
    box(mount, 0, base + .021, .013, .052, .012, .024, trim, .003);
  }
  box(mount, 0, top, length * .45, .057, .023, length, finish, .005);
  for (const side of [-1, 1]) {
    box(mount, side * .021, -.004, .01, .012, .037, .028, trim, .003);
    box(mount, side * .028, top, length * .38, .005, .009, length * .56, trim, .002);
  }
  box(mount, 0, -.012, length * .86, .009, .024, .013, trim, .002);
  compileVisuals(mount, `${model.kind}:sight`);
  mount.visible = false;
  model.sightMount = mount;
}
// A wrapper flies out to the gun's right (-x), up and a little back.
const EJECT_DIR = [-1, 0.9, -0.35];
export function createWeaponModel(kind = "pistol", parts = [], reserve = false, options) {
  const root = new THREE.Group();
  root.name = WEAPON_VISUALS[kind]?.name || contentText("weapon.defaultModel");
  const slide = new THREE.Group(),
    pump = new THREE.Group(),
    magazine = new THREE.Group();
  root.add(slide, pump, magazine);
  // Crew equipment may have its own shape on the same gameplay weapon.
  const kit = ENEMY_GUNS[options?.weaponLook], visual = kit ?? WEAPONS[kind]?.visual;
  const style = kit ? `${kind}:${options.weaponLook}` : kind;
  const reloadPose = { active: false, phase: 0, perShell: false, returning: 0, from: 0, insert: null };
  const groups = { root, slide, pump, magazine, reloadPose }, source = kit ?? visual?.model;
  // Scale the display before computing sockets and simplifying its outline.
  const glb = options?.rack && source?.rackScale ? { ...source, scale: source.rackScale } : source;
  const { supportPoint, gripPoint = [0, -0.04, 0], stockPoint = null, mounts = LONG_GUN_MOUNTS, slot = null, shove = null } = glb
    ? buildModelGun(groups, glb) : (WEAPON_BUILDERS[weaponFamily(kind)] || buildLongGun)(groups, kind);
  // A built gun's size (visual.size): its parts about the gun's origin, the
  // moving groups and the attachments with them (their own metres inside).
  // Attachments by the gun's size on any gun (mountSize: a modelled gun's too,
  // its magazine parts on their own as its magazine group is not sized).
  const size = kit ? 1 : builtSize(kind), mounted = kit ? 1 : mountSize(kind);
  const attachmentGroup = new THREE.Group(), magazineParts = new THREE.Group();
  if (size !== 1) {
    for (const part of root.children) if (part !== slide && part !== pump && part !== magazine) { part.position.multiplyScalar(size); part.scale.multiplyScalar(size); }
    for (const group of [slide, pump, magazine]) group.scale.setScalar(size);
  }
  attachmentGroup.scale.setScalar(mounted);
  magazineParts.scale.setScalar(mounted / size);
  const sized = (point) => size === 1 ? point : point.map(v => v * size);
  const muzzleAnchor = new THREE.Object3D();
  muzzleAnchor.position.set(...weaponMuzzle(kind, options?.weaponLook));
  root.add(muzzleAnchor);
  const model = {
    root,
    kind,
    size: mounted,
    baseMuzzle: muzzleAnchor.position.clone(),
    attachmentGroup,
    magazineParts, reloadPose,
    muzzle: muzzleAnchor,
    slide,
    pump, shove,
    magazine,
    // A GLB gun's points are its own vectors (its sockets may set them when it loads).
    supportPoint: supportPoint.isVector3 ? supportPoint : new THREE.Vector3(...sized(supportPoint)),
    mounts,
    gripPoint: gripPoint.isVector3 ? gripPoint : new THREE.Vector3(...sized(gripPoint)),
    // A GLB long gun's butt end on the gun's node (NaN or null: none; the hold preview's stock fit).
    stockPoint,
    // Axial position of the sling on long barrels, in gun space (m).
    sling: glb?.sling ?? 0,
    // A GLB gun's model slot (the hold preview moves it), how far the body
    // turns off the aim while it is held (visual.bodyTurn, rad; minus = to the
    // holder's right) and its poses (visual.poses, actors/weapon-hold-poses.js).
    // The pose reads them off the model, so a tool can change them live.
    modelSlot: slot ?? new THREE.Group(),
    // Magazine base from the firing grip (m) on a single-piece model.
    reloadSeat: glb ? visual?.reloadSeat ?? null : null,
    bodyTurn: visual?.bodyTurn ?? 0,
    holdPoses: slot ? visual?.poses ?? null : null,
    // The hold owns both the elbow poles and each finger's grip.
    elbows: visual?.elbows ?? null,
    hands: visual?.hands ?? null,
    sight: visual?.sight ?? null, sightMount: null, posed: false,
  };
  // The hold's record and the shot kick's, made now so holding and firing make nothing (weapon-hold-poses.js, clip-layer.js).
  prepareHold(model);
  prepareHandKick(model);
  // From the gun's data (content/weapons.js visual): the moving part the off hand rides, the shot kick the arm plays, the part a shot works.
  model.supportFollow = shove ?? groups[visual?.support?.follow] ?? null;
  model.kick = visual?.kick ?? null;
  model.stroke = groups[visual?.stroke] ?? null; // the part a shot works (visual.stroke)
  // Where a shot's spent wrapper leaves and which way it flies (visual.eject, from the muzzle; ejectDir), on the
  // gun's node; null: the gun keeps its own (view/combat/weapon-equipment-view.js ejectWrapper).
  const eject = visual?.eject;
  model.eject = eject ? muzzleAnchor.position.clone().add(new THREE.Vector3(...eject)) : null;
  model.ejectDir = eject ? new THREE.Vector3(...(visual.ejectDir ?? EJECT_DIR)).normalize() : null;
  model.stowFrom = new THREE.Matrix4(); // where it left the hand (weapon-stow.js)
  model.stowEntry = { place: null, from: null, start: 0, fade: 0 }; // its carried entry (weapon-stow.js)
  // Keep the attachment's gun-space fit when the carry pose turns the GLB.
  if (slot) slot.attach(attachmentGroup);
  else root.add(attachmentGroup);
  magazine.add(model.magazineParts);
  // The moving groups and attachment holders are read by their local
  // position only (the muzzle by getWorldPosition): a crowd unit's walk
  // leaves their world matrices to readers while they hold nothing drawn
  // (render/crowd/actor-crowd.js ON_READ).
  for (const group of [slide, pump, magazine, model.magazineParts, model.attachmentGroup]) group.userData.worldOnRead = true;
  // Preserve the animated groups; only their immutable visual children merge,
  // into one vertex-coloured mesh per group where every part is a plain
  // palette colour (else one mesh per material); each part keeps its own
  // outline hull. The frame parts on the root merge only that way (a model
  // gun's root holds its GLB slot). Every copy shares the result, so a squad's
  // guns instance (live-instances.js) and the player's own gun is a few draws.
  // Magazine attachments remain independently replaceable and are never cached.
  // A GLB gun's slot stays its own node: its hold poses move it (weapon-hold-poses.js).
  movingVisuals.compile(root, `${style}:frame`, new Set([slide, pump, magazine, muzzleAnchor, model.attachmentGroup, ...(slot ? [slot] : [])]), true, true);
  compileVisuals(slide, `${style}:slide`);
  if (!shove) compileVisuals(pump, `${style}:pump`);
  compileVisuals(magazine, `${style}:magazine`, new Set([model.magazineParts]));
  if (!slot) {
    // A built gun rides the same two wrists as a
    // model gun. Keep the rules' muzzle and flash at the firing socket.
    for (const part of root.children.slice()) if (part !== muzzleAnchor) model.modelSlot.add(part);
    root.add(model.modelSlot);
  }
  if (reserve) {
    model.variants = new Map();
    for (const kind in MOD_RULES) {
      const rule = MOD_RULES[kind];
      if (rule.mount === "action" || !compatiblePart(model.kind, kind)) continue;
      const group = new THREE.Group(), parent = rule.mount === "magazine" ? model.magazineParts : model.attachmentGroup;
      buildAttachment(model, kind, rule, group, group);
      parent.add(group);
      model.variants.set(kind, { group, parent, rule });
    }
    celShade(root);
    attachOutlines(root);
    model.root.weaponModel = model;
  } else updateWeaponAttachments(model, parts);
  return model;
}

const EMPTY_PARTS = [];
const MOUNT_FLAGS = { muzzle: 1, optic: 2, magazine: 4 };
export function selectWeaponAttachments(model, parts = EMPTY_PARTS) {
  if (!model.variants) return;
  for (const { group } of model.variants.values()) group.removeFromParent();
  model.muzzle.position.copy(model.baseMuzzle);
  let seen = 0;
  for (const part of parts) {
    const entry = model.variants.get(part.kind);
    if (!entry) continue;
    const flag = MOUNT_FLAGS[entry.rule.mount];
    if (seen & flag) continue;
    seen |= flag;
    entry.parent.add(entry.group);
    if (entry.rule.mount === "muzzle") model.muzzle.position.z += model.mounts.suppressor * model.size;
  }
}
export function showWeaponVariants(model) {
  if (model?.variants) for (const { group, parent } of model.variants.values()) parent.add(group);
}

export function updateWeaponAttachments(model, parts = EMPTY_PARTS) {
  for (const group of [model.attachmentGroup, model.magazineParts]) {
    for (const child of [...group.children]) {
      child.traverse((o) => {
        if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose();
        if (o.material && !o.material.userData?.shared) o.material.dispose();
      });
      group.remove(child);
    }
  }
  model.muzzle.position.copy(model.baseMuzzle);
  for (const { part, rule } of weaponAttachments(model.kind, parts)) {
    buildAttachment(model, part.kind, rule, model.attachmentGroup, model.magazineParts);
    if (rule.mount === "muzzle") model.muzzle.position.z += model.mounts.suppressor * model.size;
  }
  // The actor's outlines were attached before this gun was in hand.
  celShade(model.root);
  attachOutlines(model.root);
}

function buildAttachment(model, kind, rule, attachmentGroup, magazineParts) {
  if (rule.mount === "muzzle") {
    // The muzzle in the attachments' own metres (their group is the gun's size).
    const length = model.mounts.suppressor, { x, y, z } = model.baseMuzzle;
    tube(attachmentGroup, z / model.size + length / 2, y / model.size, length, .034, dark).position.x = x / model.size;
    tube(attachmentGroup, z / model.size + length - .012, y / model.size, .025, .036, edge).position.x = x / model.size;
  } else if (rule.mount === "optic") {
    // Centre the lens on the same sight line the grip and eye solve from.
    const sight = model.modelSlot && model.sight;
    const x = sight ? sight.aperture[0] / model.size : 0;
    const y = sight ? sight.aperture[1] / model.size - .041 : model.mounts.optic;
    if (model.mounts.riser && (!sight || sight.rail != null)) {
      const height = sight ? y - .01 - sight.rail / model.size : .046;
      box(attachmentGroup, x, y - .01 - height / 2, .025, .075, height, .08, dark, .004);
    }
    box(attachmentGroup, x, y, .025, .1, .025, .11, dark, .004);
    box(attachmentGroup, x - .042, y + .041, .04, .014, .07, .018, edge, .003);
    box(attachmentGroup, x + .042, y + .041, .04, .014, .07, .018, edge, .003);
    box(attachmentGroup, x, y + .075, .04, .092, .014, .018, edge, .003);
    const lens = new THREE.Mesh(
      new THREE.PlaneGeometry(0.068, 0.052),
      new THREE.MeshStandardMaterial({
        color: 0x76b7b0,
        transparent: true,
        opacity: 0.28,
        roughness: 0.15,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    lens.position.set(x, y + .041, .04);
    attachmentGroup.add(lens);
  } else if (kind.startsWith("extended")) {
    const [y, z] = model.mounts.magazine;
    box(magazineParts, 0, y, z, 0.065, 0.11, 0.075, dark, 0.008);
    box(
      magazineParts,
      0,
      y - 0.06,
      z,
      0.078,
      0.018,
      0.085,
      edge,
      0.004,
    );
  } else {
    box(
      magazineParts,
      0,
      model.mounts.floor,
      model.mounts.magazine[1],
      0.082,
      0.023,
      0.088,
      "#98805b",
      0.005,
    );
  }
}
