import { FlashEffect } from "../../engine/flash-effect.js";
import { MUZZLE_FLASH, SHORT_FLASH } from "../../content/fx/muzzle-flashes.js";
// A gun's muzzle flash, on its muzzle (+Z out of the barrel): the pack's
// medium flash at GUN_FLASH_SCALE of its size.
const GUN_FLASH_SCALE = 0.4;
export const createGunFlash = (size = 1, scale = GUN_FLASH_SCALE) => new FlashEffect(MUZZLE_FLASH, {
  scale: scale * Math.min(1, size), emission: 1.05 });
// Bullet impacts that are not actors (user, 2026-10-28): a small spark back
// toward the shooter in the round's candy colour (combat/tracer-effects.js
// recolours it per shot; 2026-11-02 made bigger and brighter, our values).
export const createBulletSpark = () => new FlashEffect(SHORT_FLASH, { scale: 0.36, opacity: 0.9, emission: 1.6, faceCamera: true,
  colors: ["#ff8e93", "#fc3947"] });
