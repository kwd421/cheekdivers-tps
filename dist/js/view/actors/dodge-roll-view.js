import * as THREE from "three";
import { rollPhase, rollProgress, diveLie, diveHold, FLIP_FROM, DIVE_DISTANCE } from "../../rules/simulation/roll.js";
import { PRONE_PIVOT } from "../../rules/simulation/hit-pose.js";
// Retargeted Quaternius UAL "Roll": its dive-to-crouch part (seconds) is
// played over the roll's duration; the stand-up after it is left out.
const ROLL_CLIP_END = 0.9;
// Now and then (chance per roll: 10%, user 2026-10-28) the held gun is tossed
// from the hand at `from` and caught at `to` (shares of the roll): thrown
// ahead to where the hand will be, outrunning the roll, tumbling.
const TOSS = Object.freeze({ from: 0.12, to: 0.86, chance: 0.1 });
// Forward lean (rad) with the hands on the ground, where the flip begins.
const PLANT_LEAN = 0.6;
// The vertices that can be a skin's lowest point however its bones turn: per
// bone (each vertex's strongest), the farthest along each of these 98
// directions in the bind pose (the 5x5x5 grid's shell). A rigid part's lowest
// point in any turn is its extreme along the turned "down"; the nearest of
// these directions is close to it. Made once per geometry.
const DIRECTIONS = [];
for (let x = -2; x <= 2; x++) for (let y = -2; y <= 2; y++) for (let z = -2; z <= 2; z++)
  if (Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) === 2) { const l = Math.hypot(x, y, z); DIRECTIONS.push(x / l, y / l, z / l); }
const candidateCache = new WeakMap();
export function lowestCandidates(geometry) {
  let list = candidateCache.get(geometry);
  if (list) return list;
  const position = geometry.attributes.position, index = geometry.attributes.skinIndex, weight = geometry.attributes.skinWeight;
  const best = new Map(), n = DIRECTIONS.length / 3;
  for (let i = 0; i < position.count; i++) {
    let bone = 0, w = -1;
    if (index && weight) for (let c = 0; c < 4; c++) { const v = weight.getComponent(i, c); if (v > w) { w = v; bone = index.getComponent(i, c); } }
    let row = best.get(bone);
    if (!row) best.set(bone, row = { score: new Float64Array(n).fill(-Infinity), vertex: new Int32Array(n).fill(-1) });
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    for (let d = 0; d < n; d++) {
      const s = x * DIRECTIONS[3 * d] + y * DIRECTIONS[3 * d + 1] + z * DIRECTIONS[3 * d + 2];
      if (s > row.score[d]) { row.score[d] = s; row.vertex[d] = i; }
    }
  }
  const picked = new Set();
  for (const row of best.values()) for (const v of row.vertex) if (v >= 0) picked.add(v);
  list = Int32Array.from(picked);
  candidateCache.set(geometry, list);
  return list;
}
export class DodgeRollView {
  constructor(player) {
    this.player = player;
    this.vertex = new THREE.Vector3();
    this.pivot = new THREE.Group();
    this.content = new THREE.Group();
    this.pivot.position.y = 0.88;
    this.content.position.y = -0.88;
    const children = [...player.root.children];
    player.root.add(this.pivot);
    this.pivot.add(this.content);
    for (const child of children) this.content.add(child);
    // Each skin's lowest-point candidates now (load), not at the first roll.
    this.content.traverse((mesh) => { if (mesh.isSkinnedMesh) lowestCandidates(mesh.geometry); });
  }
  pose() {
    // How far she lies (0..1), read by the camera that lowers with her (tps-camera.js proneDrop).
    this.player.lying = 0;
    if (this.state.rules.dive) return this.dive();
    // Hits lift the body by the baked roll-lift table at this roll time
    // (rules/simulation/hit-pose.js); the pivot below grounds the drawn skin
    // live, which wall-clock tail sway, the start pose and the gun move.
    // A skin with a roll clip plays it (dive, tucked roll, crouch); the
    // procedural roll below is the fallback.
    if (this.player.model.hasAction?.("roll")) {
      const t = Math.min(1, this.state.elapsed / this.state.rules.duration);
      this.pivot.rotation.set(0, 0, 0);
      this.pivot.position.y = 0.88;
      this.toss.s = (t - TOSS.from) / (TOSS.to - TOSS.from);
      const phase = rollPhase(t);
      this.player.model.setPose("roll", 0, { action: "roll", clipTime: phase * ROLL_CLIP_END, rollPhase: phase, carryWeapon: true,
        toss: this.toss.active ? this.toss : null });
      this.player.root.updateMatrixWorld(true);
      // The big head would sink through the floor at the clip's hip height:
      // lift the body until its lowest point is on the ground, and bring it
      // down to it where the clip dives through the air (up to 0.6 m over
      // it), so a roll goes low along the ground.
      const gap = this.lowestPoint() - this.player.root.position.y;
      if (gap) {
        this.pivot.position.y -= gap;
        this.player.root.updateMatrixWorld(true);
        this.player.model.refreshAttachments?.();
      }
      return;
    }
    const t = Math.min(1, this.state.elapsed / this.state.rules.duration),
      flip = Math.max(0, (t - FLIP_FROM) / (1 - FLIP_FROM));
    // Dash: arms reach past the head, the hands plant on the ground over its
    // last 10% while the legs tuck; the flip keeps the tuck and lets go of
    // the ground over its first quarter.
    const dash = Math.min(1, t / FLIP_FROM), smooth = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
    const reach = 1 - smooth((dash - 0.9) / 0.1),
      plant = smooth((dash - 0.9) / 0.1) * (1 - smooth(flip / 0.25));
    // The body leans forward as a whole (the rig stretches if the spine
    // curls that far): into the dive, further onto the hands.
    // The flip starts from the lean on the hands and turns with the ground
    // covered, like a ball rolling without slipping.
    const lean = smooth(dash / 0.3) * 0.35 * reach + smooth((dash - 0.9) / 0.1) * PLANT_LEAN;
    const rolled = (rollProgress(t) - DIVE_DISTANCE) / (1 - DIVE_DISTANCE);
    this.pivot.rotation.x = flip > 0 ? PLANT_LEAN + (Math.PI * 2 - PLANT_LEAN) * rolled : lean;
    this.pivot.position.y = 0.88;
    this.player.root.updateMatrixWorld(true);
    // The hands plant on the real ground ahead, not in the leaning body's frame.
    const at = this.player.root.position;
    this.player.model.setPose("roll", 0, {
      reach, plant, tuck: smooth((dash - 0.6) / 0.4),
      ground: { x: at.x, y: at.y, z: at.z, fx: this.state.direction.x, fz: this.state.direction.z },
    });
    this.player.root.updateMatrixWorld(true);
    // While rolling, the tucked body's lowest point stays on the ground
    // (the pivot is hip height when standing); eased in and out at the ends.
    const contact = Math.min(smooth(flip / 0.2), 1 - smooth((flip - 0.85) / 0.15));
    if (contact > 0) {
      this.pivot.position.y -= (this.lowestPoint() - at.y) * contact;
      this.player.root.updateMatrixWorld(true);
    }
  }
  // A dive (Helldivers 2's; roll.js diveLie): thrown forward, arms ahead,
  // laid out along the ground on her front (leaning dive.lean, a little
  // short of a quarter turn: the big head kept off the ground), then pushed
  // up by the hands as she gets up. Procedural on any skin (no clip of it).
  // A dive she can shoot from (dive.fire) brings the gun up lying: the
  // torso the gun hangs on level (hit-pose.js proneBody, the rules' numbers)
  // and the arms on it (the chibi state "prone").
  dive() {
    const rules = this.state.rules, elapsed = this.state.elapsed, lie = diveLie(elapsed, rules);
    const up = Math.min(1, Math.max(0, (elapsed - (rules.duration - rules.dive.getUp)) / rules.dive.getUp));
    this.pivot.rotation.set(lie * rules.dive.lean, 0, 0);
    this.pivot.position.y = PRONE_PIVOT;
    this.player.root.updateMatrixWorld(true);
    const at = this.player.root.position, motion = this.diveMotion ||= { ground: {} };
    const palms = THREE.MathUtils.smoothstep(up, 0, .24);
    motion.reach = 1 - palms; motion.plant = palms * (1-THREE.MathUtils.smoothstep(up,.62,1));
    motion.tuck = .42 * Math.sin(Math.PI*up);
    // The ground ahead of her as she faces now (she may have turned lying, DodgeRoll).
    const yaw = this.player.root.rotation.y;
    Object.assign(motion.ground, { x: at.x, y: at.y, z: at.z, fx: Math.sin(yaw), fz: Math.cos(yaw) });
    this.player.lying = lie;
    motion.lie = lie; motion.prone = rules.dive; motion.gunUp = diveHold(elapsed, rules);
    motion.mount = this.mount ?? null; motion.gunPose = this.gunPose ?? null;
    this.player.model.setPose("roll", 0, motion);
    this.player.root.updateMatrixWorld(true);
    // Her lowest point on the ground as far as she lies down.
    this.pivot.position.y -= (this.lowestPoint() - at.y) * lie;
    this.player.root.updateMatrixWorld(true);
    this.player.model.refreshAttachments?.();
  }
  // World height of the body's lowest skinned vertex. Only each mesh's
  // candidate vertices are skinned (lowestCandidates): skinning every 4th
  // vertex of every mesh each roll frame cost 2.4-3.6 ms on the 7900GRE.
  lowestPoint() {
    let low = Infinity;
    this.content.traverse((mesh) => {
      // (an unseen body stands for one drawn another way, rig-skin.js)
      if (!mesh.isSkinnedMesh || !(mesh.visible || mesh.userData.bodyShape)) return;
      const candidates = lowestCandidates(mesh.geometry);
      for (let k = 0; k < candidates.length; k++) {
        mesh.getVertexPosition(candidates[k], this.vertex).applyMatrix4(mesh.matrixWorld);
        if (this.vertex.y < low) low = this.vertex.y;
      }
    });
    return Number.isFinite(low) ? low : this.player.root.position.y;
  }
  cancel() {
    this.player.lying = 0;
    this.pivot.rotation.set(0, 0, 0);
    this.pivot.position.y = 0.88;
  }
}
