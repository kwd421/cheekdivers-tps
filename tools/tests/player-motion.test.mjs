import assert from "node:assert/strict";
import { CharacterMotion } from "../../dist/js/rules/simulation/character-motion.js";
import { FlatSpace } from "../../dist/js/tools/simulation/flat-space.js";
import { readMoveCommand } from "../../dist/js/rules/game/move-command.js";
import { InputState } from "../../dist/js/engine/game/input-state.js";

const motion = new CharacterMotion(0, 0, 0);
assert.equal(Object.getPrototypeOf(motion.position), Object.prototype);
const space = new FlatSpace({ width: 30, depth: 30, floorY: 0.5 });
assert.equal(motion.walk(1, 0, 1.5, space, 0.46, 1.91), 1.5);
assert.deepEqual(motion.position, { x: 1.5, y: 0.5, z: 0 });
const position = motion.position;
motion.place(-2, 0.5, 0);
assert.strictEqual(motion.position, position);
assert.deepEqual(position, { x: -2, y: 0.5, z: 0 });
assert.deepEqual(motion.transform.position, position);
assert.notStrictEqual(motion.transform.position, position);
assert.equal(Object.getPrototypeOf(motion.transform.rotation), Object.prototype);
motion.transform.position.y += 0.43;
assert.equal(position.y, 0.5, "fallen offset must not move the feet");
const wall = new FlatSpace({ width: 30, depth: 30, floorY: 0.5,
  colliders: [{ x: 0, z: 0, w: 0.4, d: 10, angle: 0, minY: 0, maxY: 4 }] });
const moved = motion.walk(1, 0, 4, wall, 0.46, 1.91);
assert.ok(motion.position.x <= -0.65);
assert.equal(moved, Math.hypot(motion.position.x + 2, motion.position.z));
// Verify exact multiplication order, arguments and distance calculation.
motion.place(1, 2, 3);
assert.equal(motion.walk(0.3, -0.7, 0.123, {
  resolveMove(p, dx, dz, radius, height) {
    assert.strictEqual(p, motion.position);
    assert.equal(dx, 0.3 * 0.123); assert.equal(dz, -0.7 * 0.123);
    assert.equal(radius, 0.46); assert.equal(height, 1.91);
    return { x: 4, y: 5, z: 7 };
  },
}, 0.46, 1.91), 5);
assert.deepEqual(motion.position, { x: 4, y: 5, z: 7 });
for (const [keys, expected] of [
  [[], { x: 0, z: 0, sprint: false }],
  [["KeyD", "KeyW", "ShiftLeft"], { x: 1, z: -1, sprint: true }],
  [["ArrowLeft", "ArrowDown", "ShiftRight"], { x: -1, z: 1, sprint: true }],
  [["KeyD", "KeyA", "KeyS", "KeyW"], { x: 0, z: 0, sprint: false }],
]) {
  const held = new Set(keys);
  assert.deepEqual(readMoveCommand({ isDown: (...codes) => codes.some(c => held.has(c)),
    consume() { assert.fail("movement command must never consume input"); } }), expected);
}
// Pure input state: held keys, between-frame taps and one-shot consumption.
{
  const input = new InputState();
  input.active = true;
  input.keyDown("KeyW");
  assert.equal(input.isDown("KeyW"), true);
  input.endFrame();
  assert.equal(input.isDown("KeyW"), true);
  input.keyUp("KeyW");
  assert.equal(input.isDown("KeyW"), false);
  input.keyDown("KeyD"); input.keyUp("KeyD");
  assert.equal(input.isDown("KeyD"), true);
  assert.equal(input.consume("KeyD"), true);
  assert.equal(input.consume("KeyD"), false);
  input.keyDown("KeyA"); input.keyUp("KeyA");
  input.active = false;
  assert.equal(input.isDown("KeyA"), false);
  assert.equal(input.consume("KeyA"), true);
  input.active = true;
  input.keyDown("KeyS"); input.keyUp("KeyS");
  input.click(0); input.requestSingleFire();
  input.endFrame();
  assert.equal(input.isDown("KeyS"), false);
  assert.equal(input.pressed.size, 0);
  assert.deepEqual(input.clicks, []);
  assert.equal(input.singleFire, false);
}
console.log("player-motion: straight walk, collision, place, arguments and move command ok");
