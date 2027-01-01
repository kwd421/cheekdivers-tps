import { magTravel } from "../actors/actor-animator.js";
import { bindRuntime } from "./view-events.js";
const STROKE_BACK = 0.39; // the stroke's rearmost (its sine's top, below)
export function applyWeaponEvent(combat, record) {
  const e = record.values, { a, b, c } = e;
  const view = combat.weaponView;
  switch (record.type) {
    case "weapon.create": Object.assign(combat.eventObjects?.get(a), view.buildWeaponVisual(b)); break;
    case "weapon.bindRuntime": bindRuntime(combat.eventObjects?.get(a), combat.eventObjects?.get(b).model); break;
    case "weapon.release": {
      const weapon = combat.eventObjects.get(a);
      view.release(weapon);
      if (weapon.runtime) combat.eventObjects.delete(weapon.runtime.id);
      combat.eventObjects.delete(a); break;
    }
    case "weapon.set":
      view.setWeapon(combat.eventObjects?.get(a), b);
      if (c && combat.ai.audioView?.listening) combat.ai.audioView.cue("weapon:swap");
      break;
    case "weapon.offhand": view.setOffhand(combat.eventObjects?.get(a)); break;
    case "weapon.stowed": view.updateStowed(a, b, c); break;
    case "weapon.equipment": view.equipment(a); break;
    case "weapon.flash": {
      const weapon = combat.eventObjects?.get(a);
      combat.view.flash(weapon, b);
      if (e.d) view.eject(weapon?.model, e.d); // a shot's round kind: its spent wrapper
      break;
    }
    // Vehicle indices match on the host and mirrors. The truck itself
    // is neither a combat resource nor its collider in world.dynamic.
    case "weapon.sentryShot": {
      const { world } = combat.ai;
      const rig = world.vehicleViews?.get(world.vehicles[a])?.userData.rig;
      const model = rig?.sentry;
      rig?.legs?.walker?.kick.reset().play();
      model?.loadRound?.(b);
      model?.feed?.();
      view.ejectFrom(model?.eject, model?.ejectDir, b);
      break;
    }
    case "weapon.cancelReload": {
      const r = combat.eventObjects?.get(a), m = r.model;
      if (!m) break;
      m.magazine.position.copy(r.magHome);
      m.reloadPose.active = false;
      break;
    }
    case "weapon.fire": {
      if (!b) break; // NPC origins are already resolved from the simulation pose.
      const r = combat.eventObjects?.get(a);
      combat.player.model.snapFiringHold(r.model, b);
      r.model?.root.updateWorldMatrix(true, true);
      break;
    }
    case "weapon.update": {
      const r = combat.eventObjects?.get(a), m = r.model;
      if (!m) break;
      m.reloadPose.active = e.reloading; m.reloadPose.phase = e.phase; m.reloadPose.perShell = e.perShell;
      // The rules' hold this step, kept for a pose that carries the gun and eases it back (character-weapon-mount.js).
      const held = m.rulesHold ||= { position: new Float64Array(3), rotation: new Float64Array(3) };
      held.position.set(e.position); held.rotation.set(e.rotation);
      if (!m.posed) {
        m.root.position.fromArray(e.position); m.root.rotation.set(e.rotation[0], e.rotation[1], e.rotation[2]);
        m.handKick?.reset();
      }
      m.slide.position.z = -Math.max(0, 1 - e.age / 0.12) * 0.025;
      if (m.stroke) m.stroke.position.z = e.age > 0.12 && e.age < 0.66 // visual.stroke
        ? -Math.sin(((e.age - 0.12) / 0.54) * Math.PI) * 0.095 : 0;
      if (m.wrapperDue && e.age >= STROKE_BACK) view.ejectWrapper(m); // the stroke back: its wrapper out
      m.magazine.position.copy(r.magHome);
      if (e.reloading && !e.perShell) m.magazine.position.y -= magTravel(e.phase) * .197;
      m.root.updateMatrix(); break;
    }
    default: return false;
  }
  return true;
}
