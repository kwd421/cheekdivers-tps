import * as THREE from "three";

const undo = new THREE.Matrix4();

function premultiply(root, m) {
  root.updateMatrix();
  root.matrix.premultiply(m).decompose(root.position, root.quaternion, root.scale);
  root.updateMatrixWorld();
}
// A held gun carried by a kicked hand (the chibi skins' arms, view/actors/chibi-arms.js). The pose runs before the gun's
// WeaponRuntime resets it to its hold, so the move is kept on the model
// (model.handKick, in its parent's space) and laid on once over each reset
// (apply) while the kick lasts (live); the next pose takes it off (undo)
// before its IK reads the gun. Made with the gun's model (prepareHandKick),
// so a shot mid-raid makes nothing.
export function prepareHandKick(model) {
  return model.handKick ||= { matrix: new THREE.Matrix4(), on: false, live: false,
    apply() { if (this.live && !this.on) { premultiply(model.root, this.matrix); this.on = true; } },
    reset() { if (!this.live) return; this.on = false; this.apply(); } };
}
// Lays the kick's move (16 numbers in the gun's parent's space, the engine
// hand-kick node's matrix: engine/anim/nodes/hand-kick.js) on the gun.
export function layHandKick(model, elements) {
  const kick = prepareHandKick(model);
  kick.live = true;
  kick.matrix.fromArray(elements);
  kick.apply();
}
// The gun's root written over (its hold put back, a carried clip's hand): the
// kick laid on it is gone with it, so the next undo takes nothing off.
export function handKickOverwritten(model) {
  const kick = model?.handKick;
  if (kick) kick.on = false;
}
// A gun's kick forgotten without touching the gun (its holder put its root
// back as built: a pool take, a new life): idle, not on.
export function stopHandKick(model) {
  const kick = model?.handKick;
  if (kick) kick.live = kick.on = false;
}
// Takes the kick off the gun; done: the kick is over (kept for the next shot, idle).
export function undoHandKick(model, done = false) {
  const kick = model?.handKick;
  if (!kick) return;
  if (kick.on) premultiply(model.root, undo.copy(kick.matrix).invert());
  kick.on = false;
  if (done) kick.live = false;
}
