import { DodgeRoll } from "../../dist/js/rules/actors/dodge-roll.js";
import { poseBody } from "../../dist/js/rules/simulation/hit-pose.js";
// W1 parity: hit volume matrices computed from pose numbers
// (rules/simulation/hit-pose.js) against the same anchors posed as Three
// nodes, for every body profile in use and the poses that move them.
import { ViewEvents } from "../../dist/js/rules/simulation/view-events.js";
import { drainViewFrame } from "../../dist/js/view/game/view-events.js";
import assert from "node:assert/strict";
import test from "node:test";
import { installRigAssets } from "./asset-hooks.mjs";
import { PLAYER_BODY } from "../../dist/js/content/actors/simulation-body.js";
import { UROS_FILES } from "../../dist/js/view/actors/uros-files.js";
const { createCourier } = await import("../../dist/js/view/actors/courier.js");
const { DodgeRollView } = await import("../../dist/js/view/actors/dodge-roll-view.js");
const { ROLL_RULES } = await import("../../dist/js/rules/simulation/roll.js");
const { FALLEN_POSE } = await import("../../dist/js/rules/simulation/enemy-death.js");
const { rollLift } = await import("../../dist/js/rules/simulation/hit-pose.js");

const TOLERANCE = 1e-5;
const out = { matrix: Array(16).fill(0), center: [0, 0, 0], radii: [0, 0, 0], weakPoint: false, part: null };
let worst = 0, compared = 0;
function check(model, label) {
  model.root.updateMatrixWorld(true);
  const source = model.hitPose;
  const sets = [[source, source.count, "readVolume", "aim"],
    [source, source.flightCount, "readFlightVolume", "flight"],
    [source.drawn, source.drawn?.flightCount, "readFlightVolume", "drawn"]];
  for (const [pose, count, read, use] of sets) {
    const volumes = model.hitVolumes.filter(v => !v.use || v.use === use);
    assert.ok(count);
    assert.equal(count, volumes.length, label);
    for (let i = 0; i < count; i++) {
      pose[read](i, out);
      const expected = volumes[i].node.matrixWorld.elements;
      for (let k = 0; k < 16; k++) {
        const error = Math.abs(out.matrix[k] - expected[k]);
        worst = Math.max(worst, error);
        assert.ok(error < TOLERANCE, `${label} ${read} ${i} element ${k}: ${out.matrix[k]} vs ${expected[k]}`);
      }
      compared++;
    }
  }
}

const POSES = [["idle", 0, {}], ["ready", 1.1, {}], ["crouch", 0, {}], ["roll", 0.4, { walking: true }],
  ["ready", 0.3, { duck: 0.5 }], ["ready", 0, { duck: 1.4 }]];
for (const phase of [0, 0.7, 1.6, 2.9, 4.4])
  for (const stride of [0.18, 0.22, 0.25, 0.3]) {
    POSES.push(["walk", phase, { stride }]);
    POSES.push(["ready", phase, { walking: true, stride }]);
  }
for (const flinch of [0.2, 0.5, 0.9]) {
  POSES.push(["idle", 0, { flinch }]);
  POSES.push(["crouch", 0, { flinch, duck: 0.3 }]);
  POSES.push(["walk", 2.2, { flinch, stride: 0.3 }]);
}
const ROOTS = [[0, 0, 0, 0, 0], [2, 0.2, -1, 0.8, 0], [-5, 1.3, 7, -2.3, 0], [1, 0, 1, Math.PI, 0],
  // Knocked down (enemy-view lie) and the player's fall (player-death-view).
  [3, FALLEN_POSE.floorOffset * 0.3, 2, 0.6, FALLEN_POSE.roll * 0.3], [3, FALLEN_POSE.floorOffset, 2, -1.2, FALLEN_POSE.roll],
  [0, 0, 0, 2.1, 1.48]];
const place = (model, [x, y, z, yaw, roll]) => { Object.assign(model.transform.position, { x, y, z }); Object.assign(model.transform.rotation, { x: 0, y: yaw, z: roll });
  model.root.position.set(x, y, z); model.root.rotation.set(0, yaw, roll); };

test("TPS hit anchors follow Uros and the four dressed R41 rigs, including the shield and rolls", async t => {
  await installRigAssets(t, UROS_FILES);
  const { skins } = await import("../../dist/js/view/actors/chibi-skins.js");
  const { PLAYER_APPEARANCE, ENEMY_APPEARANCES } = await import("../../dist/js/view/actors/appearances.js");
  const { loadImage } = await import("@napi-rs/canvas");
  t.after(() => { skins.clear(); delete globalThis.createImageBitmap; });
  assert.ok((await PLAYER_APPEARANCE.preload[0]()).rig);
  globalThis.createImageBitmap = async blob => loadImage(Buffer.from(await blob.arrayBuffer()));
  await ENEMY_APPEARANCES.taida.preload[0]();
  const bodies = { courier: () => createCourier(),
    uros: () => createCourier({ ...PLAYER_APPEARANCE, bodyProfile: PLAYER_BODY }) };
  for (const skin of ["taida", "taidaCaller", "allet", "layze"]) {
    bodies[skin] = () => createCourier({ ...ENEMY_APPEARANCES[skin], appearanceContext: { skin } });
  }
  for (const [name, make] of Object.entries(bodies)) {
    const model = make();
    if (name !== "courier") assert.ok(model.root.getObjectByProperty("isSkinnedMesh", true), name);
    for (const root of ROOTS) for (const [pose, phase, motion] of POSES) {
      place(model, root);
      poseBody(model.rig.pose, pose, phase, motion);
      model.setPose(pose, phase, motion);
      check(model, `${name} ${pose} ${phase} ${JSON.stringify(motion)} ${root}`);
    }
    model.dispose();
  }

  // The roll: torso and head on the logical pivot, the baked lift at roll time
  // (the drawn pivot grounds the skin live and is not what hits use).
  {
    const model = bodies.uros(), player = { root: model.root, model, pose: model.rig.pose };
    const view = new DodgeRollView(player);
    const dodge = new DodgeRoll(player, view);
    player.dodge = dodge;
    player.events = new ViewEvents();
    const mode = { player, events: player.events };
    for (const root of ROOTS.slice(0, 4)) for (let k = 0; k <= 40; k++) {
      place(model, root);
      dodge.state.elapsed = k / 40 * ROLL_RULES.duration;
      dodge.pose();
      drainViewFrame(mode);
      assert.ok(Math.abs(model.rig.pose.roll - k / 40) < 1e-12);
      view.pivot.rotation.set(0, 0, 0);
      view.pivot.position.y = 0.88 + rollLift(model.rig.pose.roll);
      check(model, `roll ${k / 40} ${root}`);
    }
    dodge.cancel();
    drainViewFrame(mode);
    assert.equal(model.rig.pose.roll, null);
    check(model, "after the roll");
    model.dispose();
  }

  console.log(`hit-pose parity ok: ${compared} volume reads, max error ${worst.toExponential(2)}`);
});
