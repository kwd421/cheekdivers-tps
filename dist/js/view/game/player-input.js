import { aimFromRay, aimThroughWorld, solidPast } from '../../rules/simulation/aim-ray.js';
import { TPS_CAMERA } from '../../content/camera/tps.js';
import { movementCode } from './input.js';
import { actorFrame } from './actor-snapshot.js';

export function capturePlayerInput(mode) {
  const source = mode.input, out = mode.commands[mode.localPlayerIndex];
  // Rules called between frames (a UI closed by mouse) wrote the record:
  // carry that to the device before this frame reads it back.
  if (out.blurred) source.resetInput(mode.thirdPerson);
  if (out.synced !== undefined && out.active !== out.synced) source.active = out.active;
  const tool = mode.mission?.view?.tool;
  // A held lever must not step the operator backwards on release.
  // A fresh keydown (including a different direction) is still movement.
  if (source.working && !tool) {
    for (const code of source.keys) if (movementCode(code) && !source.pressed.has(code)) source.keyUp(code);
  }
  source.working = !!tool;
  for (const key of ['keys', 'pressed', 'buttons']) {
    out[key].clear(); for (const value of source[key]) out[key].add(value);
  }
  out.clicks.length = 0;
  for (const click of source.clicks) out.clicks.push({ button: click.button });
  out.active = source.active; out.singleFire = source.singleFire;
  Object.assign(out.pointer, source.pointer);
  if (tool && !mode.paused) {
    // The same two absolute pointer channels travel to the host for a
    // workbench as for a gun. Keep the actual aiming ray at screen centre.
    for (const code of out.keys) if (movementCode(code)) out.keys.delete(code);
    for (const code of out.pressed) if (movementCode(code)) out.pressed.delete(code);
    out.pointer.x = tool.x;
    out.pointer.y = tool.y;
    out.uiBlocked = true;
  }
  if (mode.render) out.movement = { yaw: mode.render.yaw };
  if (mode.render) out.camera = { yaw: mode.render.yaw, elevation: mode.render.elevation };
  out.locked = source.locked;
  out.diagnostics = source.diagnostics;
  out.interact = source.pressed.has('KeyF'); out.wheel.length = 0;
  for (const delta of source.wheel || []) out.wheel.push(delta);
  if (source.wheel) source.wheel.length = 0;
  out.callHeld = source.callHeld; out.callKeys.length = 0;
  for (const key of source.callKeys || []) out.callKeys.push(key);
  out.finished = out.blurred = false;
}
// A guest receives aim state before tracking the local mouse. Its last
// sent pointer is stale by then. Copying it back makes those new counts
// look like an opposite recoil kick in TpsCamera.look.
export function applyAimPointer(mode) {
  const { commands, localPlayerIndex, input, thirdPerson, replayInput } = mode;
  const command = commands[localPlayerIndex];
  input.aimPointer = command.aimPointer;
  if (!thirdPerson || !replayInput) {
    if (input.locked && !command.uiBlocked) Object.assign(input.pointer, command.pointer);
    return;
  }
  // Worker and guest commands never carry the rules' pointer back. Take
  // the gun's turn once, even when several aim events share a snapshot.
  const camera = mode.aimFollowCamera, { anglesKick, recoilPitch = 0, recoilYaw = 0 } = mode.combat.aim;
  if (anglesKick && input.locked && input.active && !mode.paused && !camera.uiBlocked && !camera.fall?.active) {
    camera.pitch -= recoilPitch - (camera.recoilPitch ?? 0);
    camera.yaw -= recoilYaw - (camera.recoilYaw ?? 0);
  }
  camera.recoilPitch = recoilPitch;
  camera.recoilYaw = recoilYaw;
}
export function capturePlayerAim(mode) {
  const player = mode.players[mode.localPlayerIndex], source = mode.input,
    command = mode.commands[mode.localPlayerIndex];
  const fall = mode.aimFollowCamera?.fall;
  if (fall?.active) {
    // The view can orbit a teammate. Never use their screen ray as our aim.
    command.movement.yaw = command.camera.yaw = fall.yaw;
    command.camera.elevation = fall.pitch;
    command.aim.hit = false;
    return;
  }
  if (mode.render) {
    command.movement.yaw = mode.render.yaw;
    command.camera.yaw = mode.render.yaw;
    command.camera.elevation = mode.render.elevation;
  }
  const ray = source.pointer.inside ? player.view.aimRay(source.aimPointer || source.pointer) : null;
  const feet = ray && actorFrame(player).position;
  const aim = ray && (mode.thirdPerson ? thirdPersonAim(mode, ray, feet, command.aim) : aimFromRay(ray, feet.y, command.aim));
  command.aim.hit = Boolean(aim?.hit);
  if (aim?.hit) { command.aim.x = aim.target.x; command.aim.y = aim.target.y; command.aim.z = aim.target.z; }
}
export function finishPlayerInput(mode) {
  const command = mode.commands[mode.localPlayerIndex], source = mode.input;
  source.active = command.active;
  for (const key of source.pressed) if (!command.pressed.has(key)) source.pressed.delete(key);
  if (!command.buttons.size) source.cancelButtons();
  if (command.blurred) source.resetInput(mode.thirdPerson);
  if (command.finished) { source.callKeys.length = 0; source.endFrame(); }
  command.synced = command.active; command.blurred = false;
}

const body = { x: 0, y: 0, z: 0 }, point = { x: 0, y: 0, z: 0 };
function thirdPersonAim(mode, ray, feet, previous) {
  body.x = feet.x; body.y = feet.y + 1; body.z = feet.z;
  aimThroughWorld(ray.x, ray.y, ray.z, ray.dx, ray.dy, ray.dz, body,
    mode.thirdSolid ||= solidPast(mode), TPS_CAMERA.aimReach, point);
  return { hit: true, target: point };
}
