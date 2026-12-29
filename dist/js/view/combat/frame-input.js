import { captureViewport } from "../../engine/lib/geometry/viewport.js";

export function captureCombatInput(combat) {
  const render = combat.view.render, camera = render.camera;
  // Clip lengths are the simulation's own (createFrameInput); a worker-mode
  // frame must not carry an empty set over them.
  const input = combat.input.frame ||= {};
  const pointer = combat.browserInput?.pointer;
  input.pointer ||= { x: 0, y: 0 };
  if (pointer) { input.pointer.x = pointer.x; input.pointer.y = pointer.y; }
  // The screen as the engine defines it (camera, viewport): the rules aim through it.
  captureViewport(camera, innerWidth, innerHeight, input);
  input.cameraZoom = camera.zoom; input.viewSize = render.size;
  input.viewportReady = true;
  const q = camera.quaternion, right = input.right ||= {};
  const tx = 0, ty = 2 * q.z, tz = -2 * q.y;
  right.x = 1 + q.w*tx + q.y*tz - q.z*ty;
  right.y = q.w*ty + q.z*tx - q.x*tz;
  right.z = q.w*tz + q.x*ty - q.y*tx;
  return input;
}

