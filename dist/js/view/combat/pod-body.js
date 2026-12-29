import * as THREE from "three";
import { fillModelSlots } from "../../engine/world/model-slots.js";
import { attachOutlines } from "../../engine/render/actors/outline.js";
import { HELLPOD } from "../../content/fx/hellpod.js";

// A delivery pod's body (content/fx/hellpod.js, reinforce-pod.js: a fridge):
// the model, its doors and drawers on pivots, the face on its screen, and its
// motion: stretched by speed as it falls, landing stretched and squashing down,
// springing back; a breath in before it opens, and from that breath a stretch
// as it pops open (volume kept: width 1/sqrt(height)); the doors fly wide past
// their stop and settle, the second a beat after. Used by the raid's
// deliveries (view/combat/support-deliveries-view.js) and by scenes that place
// a pod themselves (tools/editor/cine-preview.js). Everything is made in the
// constructor; pose() only moves it.

// A spring settling on 1 from 0 (u s after it starts), past it and back. 0 before it starts.
export const settle = (u, { decay, rate }) => u <= 0 ? 0 : 1 - Math.exp(-decay * u) * Math.cos(rate * u);
// Height scale at descent 1..0 (falling) or t s standing.
export function podHeight(look, descent, t) {
  const { fallStretch, land, breath, pop, openDelay } = look;
  if (descent > 0) return 1 + fallStretch * (1 - descent);
  const spring = Math.exp(-land.decay * t);
  let h = 1 + spring * (fallStretch * Math.cos(land.rate * t) - land.squash * Math.sin(land.rate * t));
  const lead = t - (openDelay - breath.lead), u = t - openDelay;
  if (lead > 0 && u <= 0) h -= breath.squash * Math.sin(Math.PI / 2 * lead / breath.lead);
  if (u > 0) h += pop.stretch * Math.exp(-pop.decay * u) * Math.sin(pop.rate * u) - breath.squash * Math.exp(-2 * pop.decay * u);
  return h;
}
// Keep the ordinary supply arc. The extra height of a reinforcement
// starts with some downward speed, then dives steeply through the last trees.
export function dropHeight(descent, extraHeight = 0) {
  const u = 1 - descent, u2 = u * u;
  const u4 = u2 * u2;
  return 32 * (1 - u2) + extraHeight * (.45 * descent + .55 * (1 - u4 * u4));
}
// size, then the height times h and the width 1/sqrt(h) (its volume kept).
export function squash(object, size, h) {
  const w = size / Math.sqrt(h);
  object.scale.set(w, size * h, w);
}
// One plane per face row of the picture, on the pod's screen (shared by every pod).
export function faceGeometries() {
  const { screen: { size: [w, h] }, faceRows } = HELLPOD;
  return Array.from({ length: faceRows }, (_, row) => {
    const geometry = new THREE.PlaneGeometry(w, h), uv = geometry.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - (row + 1 - uv.getY(i)) / faceRows);
    return geometry;
  });
}
// The model's moving parts under pivots made beforehand (filled after the GLB
// parses), outlined there (the fill outlines only what stays in the model).
function rig(look, body, doors, drawers) {
  body.parent.updateMatrixWorld(true);
  const move = (group, names) => { for (const name of names) {
    const part = body.getObjectByName(name);
    if (part && !group.getObjectById(part.id)) group.attach(part);
  } };
  look.doors.forEach((door, i) => move(doors[i], door.parts));
  look.drawers.forEach((names, i) => move(drawers[i], names));
  for (const group of [...doors, ...drawers]) attachOutlines(group);
}
// The screen is lit: it shines through the dust (user 2026-12-09), so it is
// drawn after the particles (their renderOrder is 2..3), still under the name
// labels (10), and the fog leaves it.
const SCREEN_ORDER = 9;
export function faceMaterial(texture) {
  return new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, toneMapped: false, fog: false });
}
export class PodBody {
  // look: a pod look; faces: { material, geometries }; onFilled(model): after its GLB is in.
  constructor(look, faces, onFilled = () => {}) {
    this.look = look;
    this.group = new THREE.Group(); this.group.name = "Support delivery";
    this.body = new THREE.Group(); this.group.add(this.body);
    this.body.scale.setScalar(look.scale);
    this.doors = look.doors.map(({ hinge }) => { const pivot = new THREE.Group(); pivot.position.set(...hinge); this.body.add(pivot); return pivot; });
    this.drawers = look.drawers.map(() => { const slide = new THREE.Group(); this.body.add(slide); return slide; });
    this.faces = faces.geometries.map(geometry => {
      const face = new THREE.Mesh(geometry, faces.material);
      face.position.set(...HELLPOD.screen.at); face.visible = false; face.renderOrder = SCREEN_ORDER; this.body.add(face); return face;
    });
    const model = new THREE.Group();
    model.userData.modelSlot = { id: look.model, filled: () => { rig(look, model, this.doors, this.drawers); onFilled(model); } };
    this.body.add(model);
    attachOutlines(this.group);
    fillModelSlots(model);
  }
  // On the ground spot `at`, `descent` (1..0) down its fall or standing `t` s; face: a face row;
  // yaw: its front (+z, the doors) turned about the vertical (rules/combat/support-deliveries.js).
  pose(at, descent, t, face, yaw = 0, extraHeight = 0) {
    const { look, body } = this;
    body.position.set(at.x, at.y + dropHeight(descent, extraHeight), at.z);
    body.rotation.y = yaw;
    squash(body, look.scale, podHeight(look, descent, t));
    const u = t - look.openDelay;
    this.doors.forEach((pivot, i) => { pivot.rotation.y = look.doors[i].turn * look.doorAngle * settle(u - look.doorLag[i], look.doorSpring); });
    const out = look.drawerOut * settle(u - look.drawerLag, look.drawerSpring);
    for (const slide of this.drawers) slide.position.z = out;
    this.faces.forEach((mesh, row) => { mesh.visible = row === face; });
  }
}
