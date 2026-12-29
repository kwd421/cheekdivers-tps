import assert from 'node:assert/strict';
import { fieldSeeds } from "./tps-controls.mjs";
import { openGame } from './harness.mjs';

const game = await openGame({ width: 1920, height: 1080 });
try {
  await game.setGraphics();
  for (const seed of fieldSeeds()) await smoke(seed);
} finally { await game.close(); }

async function smoke(seed) {
  await game.openDeck({ seed, flags: "simworker" });
  const { id: map } = await game.deploy();
  const before = await game.evaluate('reedline.worker.state().player');
  await game.evaluate('reedline.worker.hold("KeyW")');
  let distance = 0;
  for (let attempt = 0; attempt < 40 && distance <= .4; attempt++) {
    await game.sleep(125);
    const after = await game.evaluate('reedline.worker.state().player');
    distance = Math.hypot(after.x - before.x, after.z - before.z);
  }
  await game.evaluate('reedline.worker.release("KeyW")');
  assert.ok(distance > .4, `${map}: walked only ${distance} m`);
  await game.evaluate('reedline.worker.configure({enemies:1,smoke:true})');
  await game.sleep(300);
  const target = await game.evaluate('reedline.worker.state().enemies.find(e => e.alive && e.health === 1)');
  assert.ok(target, `${map}: isolated target`);
  // AimAt projects onto the screen. A shoulder camera can be facing
  // entirely away from the test target, so turn before projecting it.
  const offset = await game.evaluate(`(async () => {
    const m = reedline.worker.mode, e = m.ai.actorsById.get(${JSON.stringify(target.id)});
    if (m.thirdPerson) {
      const p = m.player.position, c = m.aimFollowCamera;
      c.yaw = Math.atan2(p.x - e.position.x, p.z - e.position.z);
      c.pitch = Math.atan2(c.n.pivot + c.n.shoulderUp - .6, p.distanceTo(e.position));
      for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
    }
    return e.root.position.distanceTo(e.position);
  })()`);
  assert.ok(offset < .01, `${map}: visible target offset by ${offset} m`);
  for (let i = 0; i < 20; i++) {
    await game.evaluate(`reedline.worker.aimAt(${target.x}, ${target.y + .6}, ${target.z}); reedline.worker.fire()`);
    await game.sleep(350);
    if (await game.evaluate('reedline.worker.metrics.falls > 0')) break;
  }
  const metrics = await game.evaluate('reedline.worker.metrics');
  assert.ok(metrics.shots > 0, 'weapon fired');
  assert.ok(metrics.hits > 0, 'projectile hit enemy');
  assert.ok(metrics.falls > 0, 'enemy fell');
  assert.equal(metrics.maxLatencyFrames, 0, 'render reads the simulation frame that sampled the input');
  assert.deepEqual(game.errors, []);
  console.log(JSON.stringify({ map, distance, ...metrics, consoleErrors: 0 }));
}
process.exit();
