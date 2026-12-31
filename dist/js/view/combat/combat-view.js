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
import { shotPixels } from "../../content/weapons.js";
import { TPS_CAMERA, BLAST_RESPONSE } from "../../content/camera/tps.js";

const RIFLE = BLAST_RESPONSE.length * 4;
const HALF_FOV = Math.PI / 360;
const REFERENCE_TAN = Math.tan(TPS_CAMERA.fov * HALF_FOV);

export class CombatView {
  constructor(render) {
    this.render = render;
    this.springs = new Float64Array(RIFLE + 2);
    this.impulseAt = this.impulseEnd = 0;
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
    // Sum the incident vectors before limiting a band. Opposite shocks
    // arriving on the same frame cancel sideways regardless of event order.
    for (let i = 0; i < RIFLE; i += 4) {
      if (!(s[i] || s[i+1] || s[i+2] || s[i+3])) continue;
      const { hz, damping, limit } = BLAST_RESPONSE[i/4];
      const speed = Math.hypot(s[i+1], s[i+3]);
      if (speed > limit) {
        s[i+1] *= limit / speed;
        s[i+3] *= limit / speed;
      }
      springStep(s, i, hz, damping, dt);
      springStep(s, i+2, hz * .87, damping + .036, dt);
    }
    springStep(s, RIFLE, 10.4, .464, dt);
  }
  shotKick(now = performance.now() / 1000, kind = "carbine") {
    if (!cameraShakeScale()) return;
    this.advanceImpulse(now);
    const speed = .56 * Math.sqrt(shotPixels(kind) / shotPixels("carbine"));
    this.springs[RIFLE+1] = Math.min(speed * 1.04, this.springs[RIFLE+1] + speed);
    this.impulseEnd = Math.max(this.impulseEnd, now + .24);
    this.render.cameraImpulse = this.impulse;
  }
  blastKick(at, blast, viewer, now = performance.now() / 1000) {
    if (!cameraShakeScale() || !settings.general.tpsBlastStrength) return;
    const size = blast.slam ? 8 : blast.look === "dust" ? 4 : blast.drawn ?? blast.radius;
    if (!(size > 0)) return;
    const distance = sphereDistance(at, viewer), range = blast.cameraRange ?? 10 + 3 * size;
    if (!(distance < range)) return;
    const d = distance / range;
    const power = blast.cameraPower ?? Math.min(1, size * .12);
    const speed = 2.43 * power * (1 - d) ** 2 * (1 + .45 * d);
    if (!(speed > 0)) return;
    this.advanceImpulse(now);
    const yaw = this.render.yaw ?? 0, radius = Math.max(.8, distance);
    const side = ((at.x - viewer.x) * Math.cos(yaw) - (at.z - viewer.z) * Math.sin(yaw)) / radius;
    const above = Math.max(0, at.y - (viewer.y ?? 0)) / radius;
    const i = size < 4 ? 0 : size < 8 ? 4 : size < 16 ? 8 : 12;
    this.springs[i+1] += speed * (1 - .17 * Math.abs(side) - .43 * above);
    this.springs[i+3] += speed * .43 * side;
    this.impulseEnd = now + 1.06;
    this.render.cameraImpulse = this.impulse;
  }
  // Sample at draw rate. FOV compensation is visual only; aiming,
  // collision queries and follow-camera state never see these angles.
  sampleImpulse(out, now = performance.now() / 1000) {
    const scale = cameraShakeScale(), s = this.springs;
    if (!scale || now >= this.impulseEnd) {
      s.fill(0);
      this.render.cameraImpulse = null;
      return false;
    }
    this.advanceImpulse(now);
    const fov = this.render.camera?.fov || TPS_CAMERA.fov;
    const zoom = Math.min(1, Math.tan(fov * HALF_FOV) / REFERENCE_TAN);
    const gain = zoom * scale * (1 - (this.render.cinematic?.weight ?? 0));
    if (!gain) return false;
    let x = 0, y = 0;
    for (let i = 0; i < RIFLE; i += 4) { x += s[i]; y += s[i+2]; }
    const length = Math.hypot(x,y);
    const trim = length > .12 ? (.12 + .054 * Math.tanh((length - .12) / .054)) / length : 1;
    const a = trim * settings.general.tpsBlastStrength * .01;
    out.set(gain * (a * x + s[RIFLE]), gain * (a * y + .16 * s[RIFLE]));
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
