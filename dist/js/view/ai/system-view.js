import { settleNumbers } from "../../engine/lib/object-shape.js";
import * as THREE from "three";
import { WorldAudio } from "../audio/world-audio.js";
import { PlayerHearing } from "../../ui/game/player-hearing.js";
import { FieldAmbience } from "../audio/field-ambience.js";
import { ActorHums } from "../audio/actor-hums.js";
import { actorFrame, actorPosition } from "../game/actor-snapshot.js";
import { Graves } from "../game/graves.js";
import { EnemyView } from "./enemy-view.js";
import { aiCueMethods, CUE_HEIGHT } from "./system-cues.js";
import { acquireRuntimeObject, defineRuntimeObject, releaseRuntimeObject } from "../core/runtime-objects.js";
import { OnCamera } from "./on-camera.js";
import { ActorMarks } from "./actor-marks.js";
import { SpawnModelPool } from "./spawn-model-pool.js";
import { rulesOf } from "../../content/games/rules-of.js";
import { ParticleBatch } from "../../engine/particles.js";
import { canvasTexture } from "../../engine/world/materials.js";
import { aimGate, dropGate, moveGate } from "./drop-gate.js";
import { dropSlots } from "../../rules/ai/patrol-waves.js";
const EMPTY_VISUAL = Object.freeze({});
const RETIRED_VIEW = Object.freeze({ dispose() {} });
const PULSES = 16;
const pulsePool = (geometry, material) => {
  geometry.userData.shared = true;
  return defineRuntimeObject(PULSES, () => {
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial(material));
    mesh.userData.pulse = { mesh, age: 0, duration: 0, startY: undefined };
    settleNumbers(mesh.userData.pulse, ["age", "duration"]);
    return mesh;
  });
};
const whistleRings = pulsePool(new THREE.RingGeometry(0.94, 1, 48), {
  color: "#e7c78c", transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide,
});
const signalFlares = pulsePool(new THREE.SphereGeometry(.13, 8, 6), {
  color: 0xf76338, transparent: true, depthWrite: false,
});
const gates = defineRuntimeObject(raid => {
  const waves = rulesOf(raid?.ai?.map).patrolWaves, c = waves?.reinforcement;
  return c?.formation && c.height > 0 ? dropSlots(waves) * c.ships : 0;
}, dropGate);

// A rising point leaves the shoulder camera's sky before the drop arrives.
// Keep its wake in the world, behind cover, clear of the firing line.
const rise = t => 19 * t * (1.6 - .6 * t);
const PUFFS = 36, TRAIL = new THREE.Color(0xf76338);
// Warm core from the muffin flash (fx/grenade-burst.js).
const HOT = new THREE.Color(0xfffef7), GOLD = new THREE.Color(0xfef28e);
const SOOT = new THREE.Color(0x17121d); // the blast's ground scorch
const point = new THREE.Vector3(), size = new THREE.Vector3(), upright = new THREE.Quaternion();
function signalSmoke(scene) {
  const map = canvasTexture(64, 64, ctx => {
    const mask = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    mask.addColorStop(0, "#fff");
    mask.addColorStop(.36, "#ffffffbd");
    mask.addColorStop(1, "#ffffff00");
    ctx.fillStyle = mask;
    ctx.fillRect(0, 0, 64, 64);
  });
  const material = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false });
  return new ParticleBatch(scene, material, PULSES * (PUFFS + 4), { near: true, fixed: true, order: 2 });
}

// Sample by launch time, independent of FPS. Older puffs broaden and drift.
function drawSignal(batch, x, y, z, startY, t) {
  const fade = Math.min(1, (1 - t) * 8);
  for (let i = 0; i < PUFFS && i <= t * PUFFS; i++) {
    const birth = i / PUFFS, age = t - birth;
    const drift = age * (1.6 + .5 * Math.sin(8 * birth));
    point.set(x + drift + .23 * Math.sin(i * 2.4), startY + rise(birth) + age * 1.55, z + drift * .46 + .2 * Math.cos(i * 1.7));
    const width = (1.17 + 2.4 * age) * (1 + .18 * Math.sin(i * 1.73));
    batch.add(point, upright, size.set(width, width * 1.28, 1), TRAIL, .81 * (1 - age) * fade);
  }
  const glow = 1 + .09 * Math.sin(t * 83);
  point.set(x, y, z);
  batch.add(point, upright, size.setScalar(4.8 * glow), TRAIL, .43 * fade);
  batch.add(point, upright, size.setScalar(1.9 * glow), TRAIL, fade);
  batch.add(point, upright, size.set(2.8 * glow, .14, 1), GOLD, .78 * fade);
  batch.add(point, upright, size.set(.68, .95, 1), HOT, fade);
}

// A few filaments shear off with the load, in the existing flare batch.
function drawSpill(batch, { mesh, light }) {
  const t = light.age / .32, strength = Math.sin(Math.PI*t);
  if (!(strength > 0)) return;
  for (let i = 0; i < 12; i++) {
    const a = i*2.4 - .86*t, v = .5+.5*Math.sin(i*1.72);
    const r = light.radius * (.26 + .36*v + .48*t);
    point.set(r*Math.cos(a),r*Math.sin(a),.18+t*(2.7+4*v));
    point.applyQuaternion(mesh.quaternion).add(mesh.position);
    batch.add(point, upright, size.set(.08+.09*v, .25+.73*v*t, 1), HOT, .93*strength);
    batch.add(point, upright, size.set(.38,.66+.95*v*t,1), light.color, .37*strength);
  }
}

// As the fireball clears, vent smoke through the turret ring in the flare batch.
function drawWreck(batch, { root, age, wreck, enemy }) {
  // A flier's falling body moves independently of its grounded root.
  if (age >= 0 || !root.visible || enemy.bodyProfile.deathPose?.drop) return;
  const t = age + wreck.hold, fade = Math.min(1, -age), at = root.position;
  const scale = wreck.smokeScale ?? 1;
  const y = at.y + enemy.bodyProfile.height * .9;
  for (let i = Math.floor(t * 6); i >= 0 && t - i / 6 < 1.5; i--) {
    const a = (t - i / 6) / 1.5, width = (.62 + 1.55 * a) * scale;
    point.set(at.x + .65*a*a + .14*Math.sin(i*2.4), y + 2.65*a*scale, at.z + .25*Math.cos(i*1.6));
    batch.add(point, upright, size.set(width, width * 1.3, 1), SOOT, .62 * fade * (1-a));
  }
  const heat = Math.max(0, 1 - 1.5 * t / wreck.hold);
  if (heat) {
    point.set(at.x, y, at.z);
    batch.add(point, upright, size.set(1.2 * scale, (1.6 + .26 * Math.sin(t * 23)) * scale, 1), TRAIL, .96 * heat);
  }
}

export class AISystemView {
  constructor(render, enemyAppearanceFactory) {
    Object.assign(this, { render, enemyAppearanceFactory, onCamera: new OnCamera(render) });
    this.releaseFallen = enemy => this.releaseModel(enemy);
    this.hideWreck = enemy => { enemy.view.wreckHidden = true; };
    this.cueRootInverse = new THREE.Matrix4();
  }
  initialize(ai) {
    const { world } = ai, render = this.render;
    ai.render = render;
    ai.marks = new ActorMarks(ai.map, ai.sight, render);
    // The ground under an enemy's feet (chibi FOOTING).
    this.floor = (x, z) => world.surfaceHeightAt(x, z);
    // Actor allocation belongs to assembly, including reinforcement spawns.
    const assemble = ai.assembleEnemy;
    ai.assembleEnemy = (route, index, spawned = false) => {
      const enemy = assemble(route, index);
      const entry = spawned ? this.spawnModels?.acquire(enemy, index) : null;
      const view = enemy.view = entry?.view ?? this.enemy();
      const modelMs = view.create(enemy, index, ai.diagnostics, entry);
      if (ai.diagnostics) {
        const setup = enemy.setupProfile ||= {};
        Object.assign(setup, view.model.setupProfile);
        setup.modelMs = modelMs;
      }
      if (!view.pooled) {
        view.equipment(enemy);
        view.labels(enemy);
      }
      return enemy;
    };
    ai.graves = new Graves(render, world);
    const rules = rulesOf(ai.map);
    if (rules.thirdPerson && rules.patrolWaves) this.smoke = signalSmoke(render.scene);
  }
  audio(ai, worldVisibility) {
    const { map, player } = ai, render = this.render;
    ai.audioView = new WorldAudio();
    ai.audioView.setSpace(map.id);
    // Sounds placed in 3D around her where the game says so (rules listening).
    ai.audioView.setListening(rulesOf(map).listening);
    const surface = ai.world?.map?.stepAt;
    if (surface) {
      if (ai.audioView.listening) ai.audioView.ambience = new FieldAmbience(ai.world, map.mission);
      const floor = {};
      ai.audioView.stepAt = at => {
        const { x, z } = at ?? (player.snapshot ? actorPosition(player) : player.root.position);
        return ai.world.floorAt(x, z, floor).surface ? "stepHard" : surface(x, z);
      };
    }
    ai.audioView.prepare();
    // Its running sounds: a drone's rotors (content/audio/actor-hums.js).
    ai.hums = new ActorHums(ai.audioView, player);
    // The arcs that point at heard sounds, unless the game has none (rules hearingCues).
    ai.hearing = new PlayerHearing(player, render, ai.sight, ai.audioView, rulesOf(map).hearingCues !== false, ai.marks);
    // Recorded shots pick their indoor or outdoor take by the shooter's spot.
    if (!map.indoor && !map.interior)
      ai.audioView.indoorAt = point => ai.audioView.ambience?.enclosed(point) || worldVisibility?.isIndoor(point);
    const query = new URLSearchParams(location.search);
    ai.diagnostics = query.has("ai-log");
    ai.detailedCues = ai.diagnostics && !query.has("perf-route");
  }
  enemy() { return new EnemyView(this.render.scene, this.enemyAppearanceFactory, this.floor); }
  prepareSpawnModels(mode) {
    this.mode = mode;
    const { ai, combat } = mode;
    combat.feedback.prepareFlash(mode.player.root);
    combat.cover?.view?.prepareWrecks(ai.graves, mode.query.dynamic);
    for (const record of mode.query.records)
      if (record.object && (record.kind === "cover" || record.breakable)) combat.feedback.prepareFlash(record.object);
    for (const enemy of ai.enemies) this.prepareActor(enemy.root);
    if (!rulesOf(mode.map).patrolWaves) return [];
    this.spawnModels = new SpawnModelPool(() => this.enemy(), this.decorate, combat.enemyFire.view,
      root => this.prepareActor(root), () => this.makeCue());
    const roots = this.spawnModels.prepare(ai);
    return roots;
  }
  prepareActor(root) {
    const { ai, combat, reveal } = this.mode;
    reveal.registerBlockers(root);
    ai.graves.prepareBody(root);
    combat.feedback.prepareFlash(root);
  }
  register(ai) { for (const enemy of ai.enemies) this.render.actorRoots.add(enemy.root); }
  createCues(ai) {
    ai.cueLayer = document.createElement("div");
    ai.cueLayer.className = "enemy-cues";
    document.body.append(ai.cueLayer);
    for (const enemy of ai.enemies) this.cue(ai, enemy);
    ai.pulses = [];
  }
  makeCue() {
    const label = document.createElement("div");
    label.className = "enemy-cue";
    label.innerHTML = "<b></b><span></span><i><em></em></i>";
    label.cueDisplay = { mark: label.firstElementChild, text: label.children[1], fill: label.lastElementChild.firstElementChild };
    return label;
  }
  cue(ai, enemy) {
    const label = enemy.view.pooled?.cue ?? this.makeCue();
    label.className = "enemy-cue";
    label.hidden = true;
    ai.cueLayer.append(label);
    enemy.cue = label;
    // Over its head (the skin's overhead point when it has one), placed by
    // the engine's world UI each draw.
    const over = new THREE.Vector3();
    enemy.cueAnchor = this.render.worldUI.attach(label, () => enemy.model?.overhead
      ? enemy.model.overhead(enemy.root.position, CUE_HEIGHT, over) : over.copy(enemy.root.position).setY(enemy.root.position.y + CUE_HEIGHT));
  }
  detachCue(enemy) {
    this.render.worldUI.detach(enemy.cueAnchor);
    enemy.cueAnchor = null;
    enemy.cue?.remove();
  }
  // An enemy placed during the raid (AISystem.spawn): what register and
  // createCues gave the starting ones.
  add(ai, enemy) {
    this.render.actorRoots.add(enemy.root);
    this.cue(ai, enemy);
    if (!enemy.view.pooled && enemy.profile.inert && !enemy.profile.wakeOnHit) this.mode?.ai.graves.prepareBody(enemy.root);
  }
  remove(ai, enemy) {
    this.render.actorRoots.delete(enemy.root);
    this.detachCue(enemy);
    const index = ai.enemies.indexOf(enemy);
    if (index >= 0) ai.enemies.splice(index, 1);
    ai.graves.cancelFade(enemy.root);
    if (enemy.view.pooled) this.releaseModel(enemy);
    else {
      ai.graves.disposeBody(enemy.root);
      this.mode?.combat.feedback.releaseActor(enemy.root, enemy.id);
      enemy.view.dispose(enemy);
    }
  }
  releaseModel(enemy) {
    const { view, root } = enemy, { combat } = this.mode;
    this.render.actorRoots.delete(root);
    combat.feedback.resetActor(root, enemy.id);
    combat.meleeCues.remove(enemy);
    this.detachCue(enemy);
    enemy.cue = null;
    const fire = combat.enemyFire.byId.get(enemy.id);
    if (fire) {
      fire.visual.warning?.hide();
      if (fire.weapons) for (const weapon of fire.weapons) weapon.runtime.model = null;
      else if (fire.runtime) fire.runtime.model = null;
      fire.visual = EMPTY_VISUAL;
    }
    this.spawnModels.release(view.pooled);
    enemy.model = enemy.nameLabel = enemy.totalLabel = null;
    enemy.view = RETIRED_VIEW;
    // The fallen actor still owns its loot and coordinates.
    const fallen = actorFrame(enemy).transform;
    fallen.position.copy(root.position);
    enemy.root = fallen;
    fallen.visible = false;
  }
  whistle(ai, position = ai.player.root.position) {
    const scene = this.render.scene, ring = acquireRuntimeObject(scene, whistleRings);
    if (!ring) return;
    ring.rotation.x = -Math.PI / 2;
    ring.position.copy(position).y += 0.1;
    ring.scale.setScalar(0.4);
    ring.material.opacity = 0.5;
    const pulse = ring.userData.pulse;
    pulse.age = 0;
    pulse.duration = 0.8;
    scene.add(ring);
    ai.pulses.push(pulse);
  }
  signalFlare(ai, { x, y, z, duration, flights }) {
    const scene = this.render.scene;
    if (flights) for (const flight of flights) {
      // A blocked flank can reuse the first drop site. Keep the same aperture open.
      if (flights.some(f => f.time < flight.time && f.x === flight.x && f.z === flight.z)) continue;
      const gate = acquireRuntimeObject(scene, gates);
      if (!gate) break;
      const pulse = gate.userData.pulse;
      aimGate(pulse, flight, flights, rulesOf(ai.map).patrolWaves.reinforcement.formation.clearance);
      scene.add(gate);
      ai.pulses.push(pulse);
    }
    if (!duration) return;
    const mesh = acquireRuntimeObject(scene, signalFlares);
    if (!mesh) return;
    mesh.position.set(x, y + 1.7, z);
    mesh.scale.y = 4;
    mesh.material.opacity = 1;
    const pulse = mesh.userData.pulse;
    pulse.age = 0;
    pulse.duration = duration;
    pulse.startY = mesh.position.y;
    scene.add(mesh);
    ai.pulses.push(pulse);
  }
  updateCues(ai) { aiCueMethods.updateCues.call(ai); }
  grave(ai, enemy, at, fresh) {
    this.mode?.combat.meleeCues.remove(enemy);
    const wreck = enemy.profile?.wreck;
    if (wreck) {
      // This event reaches the whole party, including a remote gunner.
      this.mode?.combat.feedback.resetActor(enemy.root, enemy.id);
      if (enemy.nameLabel) enemy.nameLabel.visible = false;
      if (enemy.totalLabel) enemy.totalLabel.visible = false;
      if (enemy.cue) enemy.cue.hidden = true;
      ai.graves.fadeAway(enemy.root, fresh, wreck.hold, enemy.view.pooled ? this.releaseFallen : this.hideWreck, enemy);
      return;
    }
    // Its pack with the flag, unless the game leaves no bags (rules fallenBags).
    enemy.grave = ai.graves.spawn(at, fresh, rulesOf(ai.map).fallenBags === false ? null : "surrender");
    // A body down in its ragdoll lies a while first (CHIBI_RAGDOLL.lieSeconds).
    ai.graves.fadeAway(enemy.root, fresh, Math.max(enemy.model?.clipDuration?.("death") || 0, enemy.model?.ragdollLies?.() || 0),
      enemy.view.pooled ? this.releaseFallen : null, enemy);
  }
  visible(enemy, visible) {
    // Guest snapshots continue to include placed actors after their fade.
    if (visible && enemy.view?.wreckHidden) return;
    enemy.root.visible = visible;
    if (!visible) enemy.model?.setVisualActive(false);
  }
  // Posed only while it can show: in sight and on camera (on-camera.js).
  activate(enemy) {
    enemy.model?.setVisualActive(enemy.root.visible && this.onCamera.sees(enemy.root));
    enemy.model?.updateAnimation();
  }
  updatePulses(ai, dt) {
    const smoke = this.smoke, fading = smoke && ai.graves?.fading;
    if (!ai.pulses.length && !smoke?.count && !fading?.length) return;
    smoke?.clear();
    let live = 0;
    for (const pulse of ai.pulses) {
      pulse.age += dt;
      const { mesh, age, duration, startY } = pulse;
      if (age > duration) {
        releaseRuntimeObject(mesh);
        continue;
      }
      if (pulse.aperture) {
        moveGate(pulse);
        if (smoke && pulse.light.radius) drawSpill(smoke, pulse);
      } else if (startY === undefined) {
        mesh.scale.setScalar(0.4 + age * 6);
        mesh.material.opacity = Math.max(0, 0.5 - age * 0.65);
      } else {
        const t = age / duration;
        mesh.position.y = startY + rise(t);
        mesh.material.opacity = 1 - .7 * t;
        if (smoke) drawSignal(smoke, mesh.position.x, mesh.position.y, mesh.position.z, startY, t);
      }
      ai.pulses[live++] = pulse;
    }
    ai.pulses.length = live;
    if (fading) for (const state of fading) if (state.wreck && state.enemy) drawWreck(smoke, state);
    smoke?.flush();
  }
  dispose(ai) {
    ai.graves.dispose();
    ai.hearing.dispose();
    ai.hums?.dispose();
    for (const enemy of ai.enemies) {
      // Its mark over the head is the renderer's, which outlives the raid: it
      // held every raid's enemies (and so the whole raid) after it ended (2026-12-19).
      this.detachCue(enemy);
      this.render.actorRoots.delete(enemy.root);
      if (enemy.view.pooled) this.spawnModels.disposeEntry(enemy.view.pooled);
      else enemy.view.dispose(enemy);
    }
    this.spawnModels?.dispose();
    this.smoke?.material.map.dispose();
    this.smoke?.dispose();
    for (const pulse of ai.pulses) releaseRuntimeObject(pulse.mesh);
    ai.pulses.length = 0;
    ai.world.onDoorEvent = null;
    ai.sight.dispose();
    ai.audioView.dispose();
    ai.cueLayer.remove();
  }
}
