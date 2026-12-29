// Hit volumes fixed to the actor (user 2026-11-28): walking moves neither
// the hit volumes nor the torso the gun is held on (rules hit-pose.js
// poseBody); crouching, the roll, motion.duck and a flinch still do. They are
// read through a provider (rules/simulation/hit-volumes.js, "actorCapsules"
// by default) that gets the whole body profile; a held gun's hold pose crouch
// is look only (the rules pose does not read the gun).
import assert from "node:assert/strict";
import { createHitPose, poseBody, anchorMatrix } from "../../dist/js/rules/simulation/hit-pose.js";
import { createHitVolumeSource, HIT_VOLUME_PROVIDERS } from "../../dist/js/rules/simulation/hit-volumes.js";
import { Character } from "../../dist/js/rules/actors/character.js";
import { WEAPONS } from "../../dist/js/content/weapons.js";

const ROOT = { x: 1, y: 0, z: -2, rx: 0, ry: 0.7, rz: 0 };
const torso = (pose) => { const m = Array(16).fill(0); anchorMatrix(m, "torso", ROOT, pose); return m; };
const head = (pose) => { const m = Array(16).fill(0); anchorMatrix(m, "head", ROOT, pose); return m; };

// Walking (any phase, stride, run) poses the body as standing.
const still = createHitPose();
poseBody(still, "ready", 0, {});
for (const phase of [0, 0.7, 1.6, 2.9, 4.4]) for (const stride of [0.16, 0.22, 0.28]) for (const name of ["walk", "ready"]) {
  const pose = createHitPose();
  poseBody(pose, name, phase, { walking: true, stride });
  assert.deepEqual(torso(pose), torso(still), `${name} ${phase} ${stride}: torso`);
  assert.deepEqual(head(pose), head(still), `${name} ${phase} ${stride}: head`);
}
// Height changes stay: crouch, roll, duck lower the torso; a flinch tips it.
for (const [name, motion] of [["crouch", {}], ["roll", {}], ["ready", { duck: 0.5 }], ["walk", { duck: 1, walking: true }]]) {
  const pose = createHitPose();
  poseBody(pose, name, 1.3, motion);
  assert.ok(pose.torsoY < still.torsoY - 0.05, `${name} lowers the torso`);
  assert.ok(pose.torsoX > 0, `${name} tips the torso`);
}
const flinched = createHitPose();
poseBody(flinched, "ready", 0, { flinch: 0.5 });
assert.ok(flinched.torsoX < 0 && flinched.headX > 0, "a flinch kicks the torso back and the head forward");

// The provider: actorCapsules by default, given the whole profile; an
// unknown name refused.
const transform = { position: { x: ROOT.x, y: ROOT.y, z: ROOT.z }, rotation: { x: 0, y: ROOT.ry, z: 0 } };
const volumes = [{ anchor: "torso", center: [0, 0.2, 0], radii: [0.3, 0.3, 0.3] }, { anchor: "head", center: [0, 0.1, 0], radii: [0.2, 0.2, 0.2], weakPoint: true, part: "head" },
  { anchor: "root", center: [0, 0.77, 0], crouch: [0, 0.61, 0], radii: [0.25, 0.25, 0.25], use: "flight" }];
assert.throws(() => createHitVolumeSource({ profile: { hitProvider: "nope", hitVolumes: volumes }, transform, pose: createHitPose() }), /Unknown hit volume provider/);
assert.equal(Object.keys(HIT_VOLUME_PROVIDERS).join(), "actorCapsules");
assert.equal(HIT_VOLUME_PROVIDERS.actorCapsules({ profile: null, hitVolumes: volumes, transform, pose: createHitPose(), crouched: () => false }).count, 2,
  "a provider takes { profile, hitVolumes, transform, pose, crouched }");
const own = createHitVolumeSource({ profile: { hitVolumes: volumes }, hitVolumes: volumes.slice(0, 1), transform, pose: createHitPose() });
assert.equal(own.count, 1, "a caller's own volume list wins over the profile's");

// Character: the rules pose does not read the held gun (its hold crouch is
// look only), and the player's crouch moves the bullet volume's centre.
const kind = Object.keys(WEAPONS).find((k) => WEAPONS[k].visual?.model && WEAPONS[k].visual.poses?.aim?.duck > 0);
assert.ok(kind, "a GLB gun whose aim pose crouches");
let crouched = false;
const body = new Character({ profile: { hitVolumes: volumes }, team: "player", ports: { crouched: () => crouched } });
const aim = { gunPose: { ads: 1, kick: 0, shot: Infinity } };
body.weapon = { instance: { kind } };
body.setPose("ready", 0, aim);
const bare = createHitPose();
poseBody(bare, "ready", 0, aim);
assert.deepEqual(body.pose, bare, "the held gun does not change the rules pose");
const out = { matrix: Array(16).fill(0), center: [0, 0, 0], radii: [0, 0, 0], weakPoint: false, part: null };
body.hitPose.readVolume(0, out);
const atOrigin = Array(16).fill(0);
anchorMatrix(atOrigin, "torso", { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }, body.pose);
assert.deepEqual(out.matrix, atOrigin, "the torso volume sits on the posed torso");
body.hitPose.readFlightVolume(2, out);
assert.equal(out.center[1], 0.77);
crouched = true;
body.hitPose.readFlightVolume(2, out);
assert.equal(out.center[1], 0.61, "crouched: the bullet volume's crouch centre");
console.log("hit volumes ok: fixed while walking, height changes kept, provider with the profile, no hold crouch in the rules");
