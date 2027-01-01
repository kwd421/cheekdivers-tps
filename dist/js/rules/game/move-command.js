// Held keys and one-frame taps both follow GameInput.isDown; never consume.
export function readMoveCommand(input, command = {}, yaw = 0) {
  command.x = Number(input.isDown("KeyD", "ArrowRight")) - Number(input.isDown("KeyA", "ArrowLeft"));
  command.z = Number(input.isDown("KeyS", "ArrowDown")) - Number(input.isDown("KeyW", "ArrowUp"));
  if (yaw) {
    const { x, z } = command, c = Math.cos(yaw), s = Math.sin(yaw);
    command.x = x*c + z*s;
    command.z = z*c - x*s;
  }
  command.sprint = input.isDown("ShiftLeft", "ShiftRight");
  return command;
}

// On foot and in a suit, turn toward travel until an action needs the sights.
// A tap can be entirely inside one simulation tick.
export function facesSight(player, heading, atWindow = false) {
  const { input } = player;
  return !(player.sprinting && heading !== null) && !!(atWindow || player.aiming ||
    input.buttons?.has(0) || input.buttons?.has(2) || input.clicks?.length || input.singleFire ||
    player.combat?.facesAim || player.vehicle?.pendingShot);
}

// Read the trigger before the weapon, roll or interaction consumes it. Stopping
// clears the latch immediately, including a key-up followed by Shift still held.
export function breaksSprint(input) {
  return input.singleFire || input.buttons?.has(0) || input.buttons?.has(2) ||
    input.clicks?.some(c => c.button === 0 || c.button === 2) ||
    input.isDown("KeyG", "KeyV", "KeyF", "KeyQ", "KeyR", "KeyC", "Space",
      "Digit0", "Digit1", "Digit2", "Digit3", "Digit4") || input.interact;
}

export function sprintIntent(state, input, moving, blocked = breaksSprint(input)) {
  const press = input.consume("ShiftLeft") | input.consume("ShiftRight");
  return state.sprintToggle = !!moving && !blocked &&
    (press ? !state.sprintToggle : !!state.sprintToggle);
}
