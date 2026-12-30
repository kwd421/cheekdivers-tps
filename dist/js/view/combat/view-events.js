import { trim } from "../../engine/lib/object-shape.js";
import { actorFrame } from "../game/actor-snapshot.js";
import { Vec3 } from "../../engine/lib/math/vec3.js";
import { copyViewValues } from "../../rules/simulation/view-events.js";
import { CALLS } from "../../content/calls.js";
import { applyWeaponEvent } from "./weapon-events.js";

export function applyCombatEvent(combat, record) {
  const e = record.values, { a, b, c, d } = e;
  if (record.type.startsWith("weapon.")) return applyWeaponEvent(combat, record);
  switch (record.type) {
    case "damage.player": combat.damage.presentation.playerHurt(a); break;
    case "damage.enemy": combat.damage.presentation.enemyHit(a, b); break;
    case "damage.confirm": combat.damage.presentation.confirm({ downed: a, killCue: b }); break;
    case "damage.ricochet": combat.damage.presentation.ricochet(a); break;
    case "damage.cover": combat.damage.presentation.coverHit({ ...a, cover: combat.eventObjects.get(a.cover) }); break;
    case "damage.friendly": combat.damage.presentation.friendlyFlash(a); break;
    case "damage.dissolve": combat.damage.presentation.dissolve(a); break;
    case "feedback.update": combat.feedback.update(a); break;
    case "melee.update": combat.meleeCues.update(a); break;
    case "melee.strike": break; // The player's swing already sounds on windup.
    case "enemy.melee": {
      const audio = combat.ai.audioView;
      if (!audio?.listening) break;
      const at = actor(combat, a)?.root?.position;
      if (at && audio.heard(at) >= .4) audio.cue("enemy:melee", { at });
      break;
    }
    case "dodge.update": combat.justDodge.update(); break;
    case "tracer.pop": combat.tracers.pop(a, b); break;
    case "tracer.effect": combat.tracers.effect(a, b, c, d); break;
    case "tracer.update": combat.tracers.updateImpactSparks(a); break;
    case "tracer.begin": case "tracer.move": case "tracer.end": applyProjectile(combat, record); break;
    case "hud.quick": combat.hudView.refreshQuickButtons(); break;
    case "hud.weapons": combat.hudView.refreshWeaponButtons(); break;
    case "hud.update": combat.hudView.updateHud(); break;
    case "combat.cameraKick": {
      const frame = combat.view.kickFrame ||= { kickDirection: new Vec3(), hurtKick: new Vec3() };
      frame.elapsed = a; frame.quake = b; frame.shake = c;
      frame.kickDirection.copy(d.direction); frame.hurtKick.copy(d.hurt);
      combat.view.cameraKick(frame); break;
    }
    case "cover.place": {
      const cover = combat.eventObjects?.get(a);
      combat.cover.view?.place(cover, b, c, d);
      if (cover?.object && CALLS[cover.deployCall]?.cover?.dropSeconds) {
        combat.grenades.view.fx.particles.dust(cover.object.position, undefined, 7);
        combat.cover.view?.transit?.impact(cover.object.position);
      }
      if (cover?.deployCall && combat.ai.audioView?.listening)
        combat.ai.audioView.cue(`${cover.deployCall}:land`, { at: { x: b, y: c, z: d } });
      break;
    }
    case "cover.load": combat.eventObjects?.get(a)?.object?.load?.(b); break;
    case "cover.aim": combat.cover.view?.aim(combat.eventObjects?.get(a), b, c, d); break;
    case "cover.mark": combat.cover.view?.mark(combat.eventObjects?.get(a), b); break;
    case "cover.open": combat.cover.view?.open(combat.eventObjects?.get(a), b, combat); break;
    case "cover.hide": combat.cover.view?.hide(combat.eventObjects?.get(a), b, c, d, combat); break;
    case "box.wear": combat.box.view.wear(); break;
    case "box.remove": combat.box.view.remove(a); break;
    case "box.update": combat.box.view.update(a, b); break;
    case "shield.collapse": combat.shield.view.collapse(); break;
    case "shield.flash": combat.shield.view.flashAt({ point: a, from: b }); break;
    case "shield.draw": combat.shield.view.draw(a, b, c, d); break;
    case "player.sync": {
      const frame = combat.player.snapshot ? actorFrame(combat.player) : null, t = frame ? frame.transform : a;
      // Hidden while she stands inside a shut reinforcement pod (snapshotVisible false).
      const hidden = frame ? !frame.visible : false;
      if (hidden !== Boolean(combat.view.podHidden)) { combat.view.podHidden = hidden; combat.player.view.hide(hidden); }
      combat.player.view.mirror(t.position);
      combat.player.root.rotation.set(t.rotation.x, t.rotation.y, t.rotation.z); break;
    }
    case "death.update": combat.view.death.update(a, b); break;
    case "death.clear": combat.view.death.clearIris(combat); break;
    case "death.effects": combat.view.death.effects(combat); break;
    case "enemy.hideName": combat.view.hideName(actor(combat, a)); break;
    case "enemy.remove": {
      const fire = combat.enemyFire, r = fire.byId.get(a);
      if (!r) break;
      fire.view.disposeWarning(r);
      const index = fire.records.indexOf(r);
      if (index >= 0) fire.records.splice(index, 1);
      fire.byId.delete(a);
      for (const id of b) combat.eventObjects.delete(id);
      break;
    }
    case "enemy.weaponCreate": {
      const r = combat.enemyFire.byId.get(a);
      const view = combat.enemyFire.view;
      if (d && !view.setup) {
        view.setup = { count: 0, byKind: {}, modelMs: 0, batchMs: 0 };
        view.setupStart = performance.now();
      }
      r.visual = r.enemy.view.pooled?.visual ?? view.create(r.enemy, b, c, d ? view.setup : null);
      if (!r.visual.warning && r.enemy.route.role === "marksman") combat.enemyFire.view.warning(r);
      if (!r.enemy.view.pooled && combat.feedback && combat.ai.view.mode)
        combat.ai.view.prepareActor(r.enemy.root);
      break;
    }
    case "enemy.setupEnd": {
      const view = combat.enemyFire.view, setup = view.setup;
      if (!setup) break;
      const totalMs = performance.now() - view.setupStart;
      console.info("[REEDLINE ENEMY WEAPON SETUP] " + JSON.stringify({ count: setup.count, byKind: setup.byKind,
        totalMs: Number(totalMs.toFixed(2)), modelMs: Number(setup.modelMs.toFixed(2)),
        batchMs: Number(setup.batchMs.toFixed(2)), otherMs: Number((totalMs - setup.modelMs - setup.batchMs).toFixed(2)) }));
      break;
    }
    case "enemy.bindRuntime": bindRuntime(combat.eventObjects.get(b), combat.enemyFire.byId.get(a).visual.model); break;
    case "enemy.warningHide": combat.enemyFire.view.hideWarning(combat.enemyFire.byId.get(a)); break;
    case "enemy.flash": combat.enemyFire.view.flash(combat.enemyFire.byId.get(a), b, c); break;
    case "enemy.warningShow": {
      const r = combat.enemyFire.byId.get(a), input = r.warningInput ||= { enemy: r.enemy, visual: r.visual, target: new Vec3() };
      input.target.copy(c); combat.enemyFire.view.showWarning(input, combat.ai, b); break;
    }
    case "grenade.previewVisible": combat.grenades.view.previewVisible(a); break;
    case "grenade.preview": combat.grenades.view.previewPlan(a, b); break;
    case "grenade.create": combat.grenades.view.create(a, b, c, d); break;
    case "grenade.capture": combat.grenades.view.capture(a, b, c); break;
    case "grenade.burn": combat.grenades.view.burn(a); combat.eventObjects.delete(a); break;
    case "grenade.remove": combat.grenades.view.remove(a); combat.eventObjects.delete(a); break;
    case "grenade.effects": combat.grenades.view.effects(a); break;
    case "grenade.draw": {
      const life = combat.grenades.view.eventLife ||= {};
      life.alpha = b; life.fixedStep = c;
      combat.grenades.view.draw(a, life, e.live); break;
    }
    case "grenade.explode":
      combat.cover?.view?.pressure?.(a,c,combat.damage?.staggerRule?.blast);
      combat.grenades.view.explode(a,b,c,d);
      break;
    case "fire.ignite": combat.grenades.fire.view.ignite(a, b.y, c); break;
    case "fire.sound": combat.grenades.fire.view.sound(a); break;
    case "fire.update": combat.grenades.fire.view.update(a, b); break;
    case "fire.remove": combat.grenades.fire.view.remove(a); combat.eventObjects.delete(a); break;
    case "support.beam": combat.supportCalls.view.beam(a, CALLS[b]); break;
    case "support.update": applySupport(combat, a, b); break;
    default: return false;
  }
  return true;
}
export function bindRuntime(runtime, model) {
  runtime.model = model;
  if (model) runtime.magHome.copy(model.magazine.position);
}
function applySupport(combat, dt, data) {
  const view = combat.supportCalls.view;
  const saved = view.eventState ||= new Map(), active = view.eventActive ||= new Set();
  const state = view.eventDisplay ||= { casts: [], fleets: [], cooldowns: new Map() };
  active.clear();
  restoreSupport(saved, active, data.casts, state.casts);
  restoreSupport(saved, active, data.fleets, state.fleets);
  state.open = data.open; state.failing = data.failing; state.rows = data.rows; state.keys = data.keys;
  state.deliveries = data.deliveries;
  state.cooldowns.clear();
  // Each waiting call's share of its wait still left (support-calls.js: s left, of the whole).
  for (const pair of data.cooldowns) state.cooldowns.set(pair[0], pair[1] / pair[2]);
  state.live = data.live;
  view.update(dt, state);
  for (const id of saved.keys()) if (!active.has(id)) saved.delete(id);
}
function restoreSupport(saved, active, source, target) {
  trim(target, source.length);
  for (let i = 0; i < source.length; i++) {
    const value = source[i]; active.add(value.id);
    let out = saved.get(value.id);
    if (!out) saved.set(value.id, out = {});
    // Warp anchors are view-owned and persist across rule snapshots.
    const { at, dir, from } = out;
    copyViewValues(out, value);
    if (dir) { out.at = at; out.dir = dir; out.from = from; }
    target[i] = out;
  }
}

function actor(combat, id) { return id === "player" ? combat.player : combat.ai.actorsById.get(id); }

function applyProjectile(combat, record) {
  const e = record.values, records = combat.tracers.eventFlights;
  const p = records[e.id] ||= { position: new Vec3(), direction: new Vec3(),
    shot: { rules: {}, policy: {} }, hit: { point: new Vec3() } };
  p.position.copy(e.position); p.direction.copy(e.direction); p.travelled = e.travelled; p.lift = e.lift; p.liftReach = e.liftReach;
  p.speed = e.speed;
  p.shot.rules.ammoKind = e.ammo; p.shot.policy.tracerHitMode = e.mode;
  if (record.type === "tracer.begin") {
    p.shot.rules.projectileLook = e.projectileLook;
    const muzzle = e.mount == null ? null : combat.enemyFire.byId.get(e.mount)?.visual.muzzle;
    combat.tracers.beginProjectileVisual(p, muzzle);
  } else if (record.type === "tracer.move") combat.tracers.updateProjectileVisual(p);
  else {
    p.hit.point.copy(e.point); p.hit.shielded = e.shielded; p.hit.dodged = e.dodged;
    p.hit.ricochet = e.ricochet;
    p.hit.target = actor(combat, e.target);
    combat.tracers.endProjectileVisual(p, e.hit ? p.hit : null, e.impact);
    if (e.impact && e.ricochet && e.reboundBy != null && e.reboundBy === combat.player.eventActor &&
        combat.feedback?.compactHit && p.hit.target?.alive)
      combat.damage.presentation.ricochet(p.hit.point, p.hit.target);
  }
}
