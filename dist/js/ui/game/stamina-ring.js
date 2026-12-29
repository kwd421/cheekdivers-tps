import { stampStamina } from "../combat/aim-stamps.js";
import { PLAYER_MAX_STAMINA } from "../../rules/simulation/player-stamina.js";

// Stamina ring under the player's feet (the raid overlay's bars layer). Shown
// while not full or while sprinting/rolling; a stamp in 48 fill steps
// (aim-stamps.js), never arcs on the overlay. scale: canvas pixels per unit.
export function drawStaminaRing(ctx, player, feet, scale) {
  const s = player.stamina;
  if (s >= player.maxStamina - 0.1 && !player.sprinting && !player.rolling) return;
  stampStamina(ctx, scale, feet.x - 27, feet.y + 7, staminaShare(player), staminaColor(player));
}
// Her stamina over its full (a replicated player carries no maxStamina).
export const staminaShare = (player) => player.stamina / (player.maxStamina ?? PLAYER_MAX_STAMINA);
// The colour index (aim-stamps.js STAMINA_COLORS) of her stamina now.
export const staminaColor = (player) => player.rollInvulnerable ? 2 : player.stamina < 24 ? 1 : 0;
