import { drainViewFrame } from "../game/view-events.js";
import { captureCombatInput } from "./frame-input.js";
import { playerDeathViewMethods } from "./player-death.js";
import { AimRigView } from "./aim-rig-view.js";
import { WeaponEquipmentView } from "./weapon-equipment-view.js";
import { CombatFeedback } from "../../ui/combat/combat-feedback.js";
import { MeleeCues } from "./melee-cues.js";
import { JustDodgeView } from "./just-dodge-view.js";
import { DamagePresentation } from "./damage-presentation.js";
import { createCombatHud } from "../../ui/combat/combat-hud.js";
import { TracerEffects } from "./tracer-effects.js";
import { CoverView } from "./cover-view.js";
import { EnemyFireView } from "./enemy-fire-view.js";
import { GrenadesView } from "./grenades-view.js";
import { CardboardBoxView } from "./cardboard-box-view.js";
import { HoltzmanView } from "./holtzman-view.js";
import { PlayerDeathView } from "./player-death-view.js";
import { sphereDistance } from "../../engine/areas.js";
import { settings } from "../../rules/settings/settings.js";
import { springStep } from "../../engine/lib/math/scalar.js";
import { cameraShakeScale } from "../game/camera-framing.js";
import { rulesOf } from "../../content/games/rules-of.js";

export class CombatView {
  constructor(render) {
    this.render = render;
    this.springs = new Float64Array(10);
    this.impulseAt = this.impulseEnd = this.impactPower = 0;
    this.impulse = out => this.sampleImpulse(out);
  }
  bind(combat) {
    this.death = new PlayerDeathView(combat);
    Object.assign(this.death, playerDeathViewMethods);
    captureCombatInput(combat);
  }
  initializeWeapons(combat) {
    drainViewFrame({ events: combat.events, combat, player: combat.player, ai: combat.ai });
  }
  hideName(target) { if (target.nameLabel) target.nameLabel.visible = false; }
  flash(weapon, age) { weapon.flash?.show(age); }
  cameraKick(combat) {
    const scale = cameraShakeScale();
    if (!scale) {
      this.render.cameraOffset.set(0, 0, 0);
      return;
    }
    const t = combat.elapsed, q = combat.quake;
    this.render.cameraOffset
      .copy(combat.kickDirection)
      .multiplyScalar(combat.shake)
      .add(combat.hurtKick);
    this.render.cameraOffset.x += q * (Math.sin(t * 61) + 0.5 * Math.sin(t * 37 + 2.1)) / 1.5;
    this.render.cameraOffset.z += q * (Math.sin(t * 53 + 1.7) + 0.5 * Math.sin(t * 29 + 0.4)) / 1.5;
    this.render.cameraOffset.multiplyScalar(scale);
  }
  // Impulses change angular velocity, never orientation. Advance to the
  // event time too, so a hit between draws cannot restart a previous wave.
  advanceImpulse(now) {
    const dt = now - this.impulseAt, s = this.springs;
    if (dt <= 0) return;
    this.impulseAt = now;
    this.impactPower *= Math.exp(-5.5 * dt);
    springStep(s, 0, 4.35, .36, dt); // lift and counter-swing
    springStep(s, 2, 2.96, .34, dt); // lateral sway
    springStep(s, 4, 8.3, .14, dt);  // vibration
    springStep(s, 6, 2.2, .48, dt);  // settle
    springStep(s, 8, 10.4, .464, dt); // gun at shoulder
  }
  shotKick(now = performance.now() / 1000) {
    if (!cameraShakeScale()) return;
    this.advanceImpulse(now);
    this.springs[9] = Math.min(.57, this.springs[9] + .56);
    this.impulseEnd = Math.max(this.impulseEnd, now + .24);
    this.render.cameraImpulse = this.impulse;
  }
  blastKick(at, blast, viewer, now = performance.now() / 1000) {
    if (!cameraShakeScale() || !settings.general.tpsBlastStrength) return;
    const size = blast.slam ? 8 : blast.look === "dust" ? 4 : blast.drawn ?? blast.radius;
    if (!(size > 0)) return;
    const near = 1 - sphereDistance(at, viewer) / (blast.cameraRange ?? 10 + 3 * size);
    if (!(near > 0)) return;
    this.advanceImpulse(now);
    const power = blast.cameraPower ?? Math.min(1, size * .12);
    const cap = Math.max(power, Math.min(1, power * 1.6));
    // Limit the total energy of simultaneous shells. A volley can keep a
    // tremor going, but cannot multiply the strongest hit by its shell count.
    const kick = power * near * (2 - near) * Math.max(0, 1 - this.impactPower / cap);
    if (!kick) return;
    const yaw = this.render.yaw ?? 0;
    const side = (at.x - viewer.x) * Math.cos(yaw) - (at.z - viewer.z) * Math.sin(yaw);
    const sign = side < 0 ? -1 : 1;
    this.impactPower += kick;
    const s = this.springs;
    s[1] += 2.52 * kick;
    s[3] += .64 * sign * kick;
    s[5] += .57 * kick;
    s[7] -= .19 * kick;
    this.impulseEnd = now + 1.06;
    this.render.cameraImpulse = this.impulse;
  }
  // Sample at the draw rate, including between guest snapshots.
  sampleImpulse(out, now = performance.now() / 1000) {
    const scale = cameraShakeScale(), s = this.springs;
    if (!scale || now >= this.impulseEnd) {
      s.fill(0);
      this.impactPower = 0;
      this.render.cameraImpulse = null;
      return false;
    }
    this.advanceImpulse(now);
    const gain = scale * (1 - (this.render.cinematic?.weight ?? 0));
    if (!gain) return false;
    const a = gain * settings.general.tpsBlastStrength * .01;
    out.set(a * (s[0] + s[4] + s[6]) + gain * s[8],
      a * (s[2] - s[4] * .38 + s[6] * .5) + gain * s[8] * .16);
    return true;
  }
  dispose(combat) {
    combat.player.model.setWeapon(null);
    for (const weapon of combat.weapons.values()) combat.weaponView.release(weapon);
    combat.weaponView.dispose();
    combat.tracers.dispose();
    combat.hudView.dispose();
    combat.iris?.dispose();
  }
}
// Explicit construction ports: rules choose only the provider each system needs.
export function createCombatPorts(render) {
  const presentation = new CombatView(render);
  return {
    presentation,
    hud: combat => createCombatHud({
      state: () => combat,
      commands: {
        equipSlot: slot => combat.equipSlot(slot), useQuick: index => combat.useQuick(index),
        focusWeapon: () => combat.focusWeapon(), holdRandom: () => combat.grenades.holdRandom(),
        treat: (...args) => combat.player.useItem(...args),
      },
      screen: render.worldUI, loadout: rulesOf(combat.ai.map).loadout && { ...rulesOf(combat.ai.map).loadout, guns: rulesOf(combat.ai.map).weaponRules.guns, calls: rulesOf(combat.ai.map).supportCalls,
        callRules: rulesOf(combat.ai.map).calls },
    }),
    tracers: combat => new TracerEffects(render, combat.player, combat.ai),
    damage: combat => new DamagePresentation(combat), cover: map => new CoverView(map.root),
    enemyFire: () => new EnemyFireView(render.camera),
    equipment: combat => new WeaponEquipmentView(combat),
    aim: combat => new AimRigView(combat), feedback: combat => new CombatFeedback(combat),
    melee: combat => new MeleeCues(combat), grenades: combat => new GrenadesView(combat), justDodge: combat => new JustDodgeView(combat),
    box: combat => new CardboardBoxView(combat), shield: combat => new HoltzmanView(combat),
  };
}
