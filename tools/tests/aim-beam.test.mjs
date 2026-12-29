import assert from 'node:assert/strict';
import * as THREE from 'three';
import { aimBeamRay, updateAimBeam } from '../../dist/js/rules/simulation/aim-beam.js';
import { screenRay, groundRay } from '../../dist/js/rules/simulation/combat-math.js';
import { ENEMY_BODIES } from '../../dist/js/content/actors/simulation-body.js';
import { createActorHitPoseSource } from '../../dist/js/rules/simulation/hit-pose-source.js';
import { Vec3 } from '../../dist/js/engine/lib/math/vec3.js';
import { AimRig } from '../../dist/js/rules/combat/aim-rig.js';
import { CharacterMotion } from '../../dist/js/rules/simulation/character-motion.js';
let worst = 0;
for (const camera of [new THREE.OrthographicCamera(-15, 15, 9, -9, 0.1, 200), new THREE.PerspectiveCamera(50, 1.8, 0.1, 200)]) {
  camera.position.set(13, 17, 11); camera.lookAt(2, 0, -1); camera.updateMatrixWorld(true);
  const input = { width: 1920, height: 1080, near: camera.near, far: camera.far,
    perspective: camera.isPerspectiveCamera, world: camera.matrixWorld, inverseProjection: camera.projectionMatrixInverse };
  const combat = { frameInput: input, aim: { screen: { x: 0, y: 0 } } };
  for (let i = 0; i < 1000; i++) {
    const x = i * 17 % 1920, y = i * 29 % 1080, dx = Math.sin(i) * 80, dy = Math.cos(i) * 80;
    combat.aim.screen.x = x; combat.aim.screen.y = y; updateAimBeam(combat);
    const a = screenRay(input, x + dx, y + dy), b = aimBeamRay(combat.aimBeam, dx, dy);
    const error = Math.max(a.origin.distanceTo(b.origin), a.direction.distanceTo(b.direction),
      groundRay(a, 0.77).distanceTo(groundRay(b, 0.77)));
    worst = Math.max(worst, error); assert.ok(error < 1e-8, error);
  }
}
// Cursor contact on a short airborne target must aim inside its flight volume.
const bodyProfile = ENEMY_BODIES.airDrone;
const motion = new CharacterMotion(3, bodyProfile.movement.clearance, -2);
const enemy = { alive: true, visibleToPlayer: true, bodyProfile,
  hitPose: createActorHitPoseSource(motion.transform, {}, bodyProfile.hitVolumes) };
const aim = new AimRig({
  input: { pointer: { inside: true }, aimBeam: {
    origin: new Vec3(3, 10, -2), direction: new Vec3(0, -1, 0), dx: new Vec3(), dy: new Vec3(),
  } },
  player: { position: new Vec3() },
  ai: { enemies: [enemy] },
  cover: { rayHit: () => null },
});
const target = aim.sampleTarget(false);
assert.equal(aim.aimedActor, enemy);
assert.deepEqual(target.toArray(), [3, motion.position.y + bodyProfile.aimHeight, -2]);
console.log(`world aim beam: 2000 orthographic/perspective samples, worst world error ${worst}`);
