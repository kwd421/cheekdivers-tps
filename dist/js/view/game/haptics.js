import { encodeTrigger } from "../../engine/input/dualsense-report.js";
import { GamepadHaptics } from "../../engine/input/gamepad-haptics.js";
import { AIM_TRIGGER, EVENT_HAPTICS, WEAPON_HAPTICS } from "../../content/input/haptics.js";
import { WEAPONS, weaponFamily } from "../../content/weapons.js";
import { settings } from "../../rules/settings/settings.js";
import { canUsePersonalGun } from "../../rules/game/vehicle-drive.js";
import { onSettingsChange } from "../../engine/core/settings.js";
import { actorFrame } from "./actor-snapshot.js";

let output;
// The permission and connection belong to the page, across shelter and raids.
export function gamepadHaptics() {
  if (!output) {
    output = new GamepadHaptics(navigator);
    output.setEnabled(settings.controls.gamepadHaptics);
    onSettingsChange(() => output.setEnabled(settings.controls.gamepadHaptics));
    window.addEventListener("gamepadconnected", () => output.changed());
    window.addEventListener("gamepaddisconnected", () => output.changed());
    void output.restore();
  }
  return output;
}

const aim = encodeTrigger(AIM_TRIGGER);
const weapons = new Map(Object.entries(WEAPON_HAPTICS).map(([kind, profile]) =>
  [kind, { ...profile, trigger: encodeTrigger(profile.trigger) }]));
const weaponEffect = kind => weapons.get(kind) || weapons.get(weaponFamily(kind));

function inPlay(mode) {
  return mode.input.active && !mode.preparing && !mode.paused && mode.player &&
    !mode.player.dead && !mode.player.inventoryOpen && !mode.mission?.mapOpen &&
    !document.hidden && document.hasFocus();
}

export function syncHapticTriggers(mode) {
  const haptics = mode.input?.haptics;
  if (!haptics?.enabled) return;
  if (!inPlay(mode)) { haptics.stop(); return; }
  if (!haptics.transport) return;
  const combat = mode.combat;
  const active = canUsePersonalGun(mode.player) && !combat?.grenades?.held ? combat?.active : null;
  const offhand = active && combat.offhand;
  const right = active && !active.runtime?.reloading ? weaponEffect(active.instance.kind)?.trigger : null;
  const left = offhand
    ? (!offhand.runtime?.reloading && weaponEffect(offhand.instance.kind)?.trigger)
    : (right && aim);
  haptics.setTriggers(left || null, right || null);
}

export function playHapticEvent(mode, record) {
  const haptics = mode.input?.haptics;
  if (!haptics?.enabled) return;
  switch (record.type) {
    case "audio.play": {
      const { name, args } = record.values;
      if (name !== "weapon") return;
      const [event, kind, , position] = args;
      // Local weapon sounds have no position. Enemy reloads are spatial, and
      // throwing a grenade also uses the reload sound.
      if (position || !Object.hasOwn(WEAPONS, kind) || !inPlay(mode)) return;
      if (event === "shot") haptics.pulse(weaponEffect(kind)?.shot);
      else if (event === "reload-start" || event === "reload-seat") haptics.pulse(EVENT_HAPTICS[event]);
      break;
    }
    case "damage.player":
      if (record.values.a.damage > 0 && !record.values.a.armorless && inPlay(mode))
        haptics.pulse(EVENT_HAPTICS[record.type]);
      break;
    case "damage.confirm":
      if (inPlay(mode)) haptics.pulse(EVENT_HAPTICS[record.type]);
      break;
    case "grenade.explode": {
      if (!inPlay(mode)) return;
      const pulse = EVENT_HAPTICS[record.type], at = record.values.a, p = actorFrame(mode.player).position;
      const distance = Math.hypot(at.x - p.x, at.y - p.y - 1, at.z - p.z);
      haptics.pulse(pulse, 1 - distance / pulse.range);
      break;
    }
  }
}

export function playHeavyStep(mode, enemy, strength) {
  const haptics = mode.input?.haptics;
  if (haptics?.enabled && strength > 0 && enemy.profile?.heavyFootsteps && inPlay(mode))
    haptics.pulse(EVENT_HAPTICS["heavy-step"], strength);
}
