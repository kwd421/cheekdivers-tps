import { actorFrame } from "../game/actor-snapshot.js";
import { MEDIA } from "../../content/fx/support-media.js";
const { theExitArt, noiseArt } = MEDIA;
import * as THREE from "three";
import { rulesOf } from "../../content/games/rules-of.js";
import { gameFor } from "../../content/games/index.js";
import { CallScope } from "../../ui/combat/call-scope.js";
import { CanvasLayers } from "../../engine/ui/canvas-layers.js";
import { SkyShots } from "./sky-shot.js";
import { descentHeight } from "../../rules/combat/flyover-cast.js";
import { FlyoverView } from "./flyover-view.js";
import { OrbitalDrop } from "./orbital-drop.js";
import { ParticleBatch } from "../../engine/particles.js";
import { FleetShadows } from "./fleet-shadows.js";
import { SupportMarks } from "./support-marks.js";
import { CallMenu } from "../../ui/combat/call-menu.js";
import { EffectPool, MeshEffectBatch, RibbonEffectBatch } from "../../engine/render/effect-batch.js";
import { CHARGE_PARTS } from "./beam-blast-fx.js";
import { CallSounds, soundCharge } from "../audio/call-sounds.js";
import { shaftMaterial, RAMP } from "./beam-blast-shader.js";
import { CALLS } from "../../content/calls.js";
import { CASTS } from "../../rules/combat/call-casts.js";
import { SupportTransit } from "./support-transit.js";
import { SupportDeliveriesView } from "./support-deliveries-view.js";
import { BEACON_RISE } from "../../rules/simulation/grenade-rules.js";
import { defineRuntimeWarmup } from "../core/raid-render-warmup.js";
import { glowMaterial, FX_LAYER } from "../../engine/core/bloom-pipeline.js";
import { shaderTimePhase } from "../../engine/render/shader-basics.js";

// Support calls on screen (support-calls.js): the code menu (over the
// player's head, or docked over the status panel), each call's cooldown with the status icons (as 쓰라림's),
// a landed beacon's light shaft, the cast (call-scope.js) and a salvo's
// fleet (fleet-shadows.js) and lasers. After the Fatima teaser PV
// (2:03-2:12): the screen whites out at the call's flashes; the fleet fires
// from one side of the sky, so every laser leans the same way (away from
// the camera, in from the top of the screen), white-hot in a red sleeve; it
// narrows onto its spot and slams down past its width (pixelfx warp-in's
// beam: github.com/patch-gg/pixelfx, MIT), a fat beam; before it, its
// impact point glows on the ground, brightening from when it is lit.
const EMPTY = [];
const between = ([a, b]) => a + Math.random() * (b - a);
const ART = { theExit: theExitArt };
// The shaft: a thin bright core in a wider soft sleeve, up from the beacon,
// both fading out upward (fade: the falloff's power), and a pool of its light
// on the ground round it (pool: its radius, m, and opacity) (user 2026-11-11:
// it read flat, an even tube).
const SHAFT = { height: 26, core: 0.05, sleeve: 0.26, strike: 0xff3448, support: 0x3aa2ff, fade: 1.6, pool: [1.7, 0.5] };
const flagshipTint = new THREE.Color(RAMP[3]);
// The fade up the shaft (alpha, bottom to top: a cylinder's v runs up).
const FADE_UP = (() => {
  const n = 64, data = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) data.fill(Math.round(255 * (1 - i / (n - 1)) ** SHAFT.fade), i * 4, i * 4 + 4);
  const texture = new THREE.DataTexture(data, 1, n);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
})();
const pool = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
const poolMaterial = (map, color) => new THREE.MeshBasicMaterial({ map, color, transparent: true, opacity: SHAFT.pool[1],
  depthWrite: false, blending: THREE.AdditiveBlending });
// Laser: its colours, lean (sideways share per metre up), a blast's width
// (the flagship's flagship times wider: user 2026-11-12, thicker from the start),
// the slam's overshoot and its decay rate, how long it outlasts its hit,
// the white-out's peak and length.
const LASER = { flow: 100 * 3 / SHAFT.height, /* 100 m/s down the shaft (texture repeat 3) */ lean: 0.55, blast: 3.5, flagship: 1.6, slam: 0.85, settle: 14, after: 0.25,
  flash: 0.85, flashMs: 320 };
// Thin falling streaks beside the shaft at its downward texture speed, drawn
// like our tracers (tracer-effects.js) but pointed at both ends, no blunt nose
// (user 2026-11-12: lines, not stones; crisp): solid red, not additive, so
// they read over the white core. Unit lathe along local y, the head (-y) down.
// Each wears a fake glow (user 2026-11-12: white line, red outside): a soft
// red band facing the camera round its axis, added on, glow x its width.
const STREAM = { count: 144, radius: [0.27, 0.5], width: [0.02, 0.032], length: [1.6, 3], glow: 5, glowLength: 1.2 }; // radius: hugging the sleeve (0.26), shaft-scaled
const streakGeometry = () => new THREE.LatheGeometry([new THREE.Vector2(0, -0.5), new THREE.Vector2(1, -0.4),
  new THREE.Vector2(0.45, 0.2), new THREE.Vector2(0, 0.5)], 6);
const streakMaterial = () => new THREE.MeshBasicMaterial({ color: RAMP[7], transparent: true, opacity: 1, depthWrite: false });
// The glow band: falls off across its width, thins toward both ends.
function glowTexture() {
  const canvas = document.createElement("canvas"), ctx = canvas.getContext("2d"), w = 16, h = 64;
  canvas.width = w; canvas.height = h;
  const image = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const across = (x + 0.5) / w * 2 - 1, along = (y + 0.5) / h * 2 - 1, i = (y * w + x) * 4;
    image.data[i] = image.data[i + 1] = image.data[i + 2] = 255;
    image.data[i + 3] = 255 * Math.exp(-across * across * 5) * Math.max(0, 1 - along * along) ** 1.5;
  }
  ctx.putImageData(image, 0, 0);
  return new THREE.CanvasTexture(canvas);
}
const glowBand = () => new THREE.PlaneGeometry(1, 1);
const glowBandMaterial = (map = new THREE.Texture()) => new THREE.MeshBasicMaterial({ map, color: RAMP[4], transparent: true,
  opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending });
const glowTransform = new THREE.Object3D(), streakEye = new THREE.Vector3();
const streakTransform = new THREE.Object3D();
const streamUnscale = new THREE.Matrix4();
const UP = new THREE.Vector3(0, 1, 0), lean = new THREE.Vector3();
const headPoint = {}, falling = new THREE.Vector3();
const cylinder = (r) => new THREE.CylinderGeometry(r, r, SHAFT.height, 12, 1, true).translate(0, SHAFT.height / 2, 0);
// Beacon shafts. The incoming laser volley shares its own batch below.
function shaftMaterials() {
  const glow = (color, opacity, map = null, alphaMap = null) => new THREE.MeshBasicMaterial({ color, map, alphaMap, transparent: true,
    opacity, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, forceSinglePass: true });
  const materials = {};
  for (const kind of ["strike", "support"])
    materials[kind] = { core: glow(SHAFT[kind], 0.9, null, FADE_UP), sleeve: glow(SHAFT[kind], 0.28, null, FADE_UP) };
  for (const m of Object.values(materials)) glowMaterial(m.core, 1.2);
  return materials;
}
// The top-down warp variants use a separate capture. World fleet shadows,
// ground warnings, beacons and lasers warm in their live scene.
defineRuntimeWarmup(() => {
  const group = new THREE.Group();
  group.add(...new FleetShadows(group, null, false).warmMeshes());
  return group;
});

export class SupportCallsView {
  // docked: the menu slides up over the status panel, bottom left, instead of
  // standing over the player's head (third person, where that is over the aim).
  constructor(combat, render, { docked = false, watching, reveal } = {}) {
    this.watching = watching;
    this.combat = combat;
    this.render = render;
    this.sounds = new CallSounds(combat.ai.audioView);
    this.menu = document.createElement("div");
    const portal = rulesOf(combat.ai.map).extraction?.portal;
    this.menu.className = portal ? "call-menu flight-calls" : "call-menu";
    this.menu.hidden = true;
    // The panel that holds the status: the loadout card, or the vitals alone.
    const status = docked && combat.hudView && (combat.hudView.vitalsHost ?? combat.hudView.vitalsHud);
    if (status) {
      if (portal) status.classList.add("flight-loadout");
      this.dock = document.createElement("div");
      this.dock.className = "call-dock";
      this.dock.append(this.menu);
      this.menu.dataset.warmClass = "sliding";
      status.append(this.dock);
    } else document.body.append(this.menu);
    this.cooldownBox = document.createElement("div");
    this.cooldownBox.className = "call-cooldowns";
    (combat.hudView?.vitalsHud || document.body).append(this.cooldownBox);
    const names = portal ? gameFor(combat.ai.map.id).kit?.callNames : undefined;
    this.callMenu = new CallMenu(this.menu, this.cooldownBox, ART, portal, names);
    this.coreGeometry = cylinder(SHAFT.core);
    this.sleeveGeometry = cylinder(SHAFT.sleeve);
    this.streakGeometry = streakGeometry();
    this.streakMaterial = streakMaterial();
    this.glowGeometry = glowBand();
    this.glowMaterial = glowBandMaterial(glowTexture());
    this.flow = new THREE.TextureLoader().load(noiseArt);
    this.flow.wrapS = this.flow.wrapT = THREE.RepeatWrapping;
    this.flow.repeat.set(2, 3);
    this.materials = shaftMaterials();
    this.pools = { strike: poolMaterial(combat.grenades.view.glowTexture, SHAFT.strike),
      support: poolMaterial(combat.grenades.view.glowTexture, SHAFT.support) };
    this.shafts = new Map();
    // Where the calls are seen in the world: no scope, the fleet its shadows.
    const inWorld = Boolean(rulesOf(combat.ai.map).callsInWorld);
    const players = combat.ai.players?.length || 1;
    this.skyShots = inWorld ? new SkyShots(render.scene, combat.tracers, players) : null;
    // A flyover call's plane and its shots (the Eagles), in either game.
    this.flyovers = new FlyoverView(render.scene, players, combat.tracers);
    const kitCalls = (players > 1 ? gameFor(combat.ai.map.id).kit?.calls : combat.session?.raid?.calls) ?? rulesOf(combat.ai.map).supportCalls ?? [];
    this.orbitals = new Map(Object.entries(CALLS).filter(([kind, call]) => call.orbital && kitCalls.includes(kind))
      .map(([kind, call]) => [kind, Array.from({ length: players }, () => new OrbitalDrop(render.scene, call.orbital))]));
    this.orbitalSlots = [...this.orbitals.values()].flat();
    if (this.orbitalSlots.length) {
      const slots = this.orbitalSlots.reduce((sum, prop) => sum + Math.max(3, 2 * prop.vents.length), 0);
      this.slipstream = RibbonEffectBatch.wake(render.scene, 3, slots, "Orbital slipstream");
      this.slipstream.mesh.material.blending = THREE.AdditiveBlending;
      this.slipstream.mesh.material.color.set(0xffde92);
      this.ventGlow = new ParticleBatch(render.scene, new THREE.MeshBasicMaterial({
        map: combat.grenades.view.fx.flashMap, transparent: true, depthWrite: false,
        blending: THREE.AdditiveBlending, toneMapped: false,
      }), slots, { fixed: true, order: 5, gain: 1.35 });
      this.ventGlow.mesh.userData.groundProjectionReceiver = false;
    }
    this.scopes = new Map();
    this.scopeSlots = new Map(Object.entries(CALLS).filter(([, call]) => CASTS[call.cast].scope && call.cutInSeconds)
      .map(([kind, call]) => [kind, Array.from({ length: players }, () => new CallScope(call, inWorld))]));
    // The casts' cut-ins and scopes, one UI canvas layer over the HUD (screen px).
    this.scopeLayers = new CanvasLayers({ className: "call-scope",
      layers: [{ name: "scope", paint: (ctx) => { for (const scope of this.scopes.values()) scope.paint(ctx); },
        warm: (ctx) => { for (const slots of this.scopeSlots.values()) slots[0].warm(ctx); } }] });
    this.deliveries = new SupportDeliveriesView(combat, render.scene, render.renderer, render, reveal);
    if (portal) combat.cover.view.transit = this.deliveries.transit = new SupportTransit(combat, render.scene, players, this.deliveries.slots);
    this.flashSlots = Array.from({ length: 4 }, () => {
      const element = document.createElement("div");
      element.className = "call-flash";
      document.body.append(element);
      const animation = element.animate([{ opacity: LASER.flash }, { opacity: 0 }],
        { duration: LASER.flashMs, easing: "ease-out" });
      animation.cancel();
      return { element, animation };
    });
    this.nextFlash = 0;
    this.lasers = new Map();
    this.fleet = new FleetShadows(render.scene, render.renderer, true, inWorld, players);
    this.flashed = new Map();
    this.marks = new SupportMarks(render.scene, combat.grenades.view.glowTexture, players);
    this.charged = new Set();
    this.floorAt = (x, z) => combat.ai.world.floorHeightAt(x, z);
    this.chargeAt = new THREE.Vector3();
    this.chargeParts = new Map(Object.entries(CALLS).filter(([, call]) => call.flagship).map(([kind, call]) =>
      [kind, { ...CHARGE_PARTS, hold: (call.flagship.at + call.flagship.grow) - call.flagship.at }]));
    this.snaps = [];
    const calls = Object.values(CALLS);
    const lasers = this.marks.capacity;
    const flagships = players * calls.filter(call => call.flagship).length;
    const strip = new THREE.PlaneGeometry(2 * SHAFT.sleeve, SHAFT.height).translate(0, SHAFT.height / 2, 0);
    this.beams = new MeshEffectBatch(render.scene, strip, glowMaterial(shaftMaterial(this.flow), 1.42),
      lasers + flagships, { fixed: true, data: true, order: 3 });
    this.beams.mesh.name = "Fleet shafts";
    this.beams.mesh.layers.enable(FX_LAYER);
    this.shaftPools = {
      strike: new EffectPool(() => this.buildShaft("strike"), calls.length, { fixed: true }),
      support: new EffectPool(() => this.buildShaft("support"), calls.length, { fixed: true }),
      laser: new EffectPool(() => this.buildShaft("laser"), lasers, { fixed: true }),
      flagship: new EffectPool(() => this.buildShaft("flagship"), flagships, { fixed: true }),
    };
    this.shaftSlots = Object.values(this.shaftPools).flatMap(pool => pool.free);
    for (const group of this.shaftSlots) {
      group.visible = false;
      render.scene.add(group);
    }
    this.frame = 0;
  }
  buildShaft(kind) {
    const m = this.materials[kind], group = new THREE.Group();
    group.userData.kind = kind;
    group.userData.slot = { group, age: 0, frame: 0 };
    if (m) {
      group.add(new THREE.Mesh(this.coreGeometry, m.core), new THREE.Mesh(this.sleeveGeometry, m.sleeve));
      group.children.forEach((o) => { o.renderOrder = 3; o.frustumCulled = false; });
      group.children[0].layers.enable(FX_LAYER); // its core blooms
    }
    if (kind === "flagship") {
      const mesh = new THREE.InstancedMesh(this.streakGeometry, this.streakMaterial, STREAM.count);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.renderOrder = 4;
      const glow = new THREE.InstancedMesh(this.glowGeometry, this.glowMaterial, STREAM.count);
      glow.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      glow.frustumCulled = false;
      glow.renderOrder = 3;
      group.add(glow);
      group.userData.stream = { mesh, glow, particles: Array.from({ length: STREAM.count }, () =>
        ({ x: 0, z: 0, phase: 0, width: 0, length: 0 })) };
      group.add(mesh);
    }
    if (this.pools[kind]) {
      const light = new THREE.Mesh(pool, this.pools[kind]);
      light.scale.setScalar(SHAFT.pool[0]);
      light.position.y = 0.03;
      light.renderOrder = 2;
      group.add(light);
    }
    return group;
  }
  shaft(kind) {
    const group = this.shaftPools[kind].take();
    if (!group) return null;
    group.position.set(0, 0, 0);
    group.quaternion.identity();
    group.scale.setScalar(1);
    const stream = group.userData.stream;
    if (stream) for (const p of stream.particles) {
      const angle = Math.random() * Math.PI * 2, radius = between(STREAM.radius);
      p.x = Math.cos(angle) * radius;
      p.z = Math.sin(angle) * radius;
      p.phase = Math.random();
      p.width = between(STREAM.width);
      p.length = between(STREAM.length);
    }
    group.visible = true;
    return group;
  }
  releaseShaft(group) {
    group.visible = false;
    this.shaftPools[group.userData.kind].release(group);
  }
  // Party beacons use the same id in grenade.draw and support.update,
  // even when the local equipment snapshot has no object for that id.
  beam(id, call) {
    if (this.shafts.has(id)) return;
    const group = this.shaft(call.kind === "support" ? "support" : "strike");
    if (!group) return;
    const slot = group.userData.slot;
    slot.age = 0;
    slot.drop = call.cover?.dropSeconds ? call.cover : null;
    slot.cargo = undefined;
    this.shafts.set(id, slot);
  }
  updateMenu(state) {
    const down = this.combat.dead;
    this.callMenu.update(state, down, down && this.watching?.());
    this.dock?.parentElement.classList.toggle("down", !!down);
    if (!state.open || this.dock) return; // Docked: CSS alone places it.
    this.menuLayer ||= this.render.worldUI.layer(this.menu);
    const head = this.menuLayer.point(actorFrame(this.combat.player).position, headPoint, 2.3);
    const x = Math.round(head.x * 10), y = Math.round(head.y * 10);
    if (x === this.menuX && y === this.menuY) return;
    this.menuX = x;
    this.menuY = y;
    this.menu.style.transform = `translate(${x / 10}px, ${y / 10}px) translate(-50%, -100%)`;
  }
  updateShafts(dt, live) {
    const grenades = this.combat.grenades.view;
    // A scripted shot (?reinforce-cam) shows the pod, not the beacon's light shaft and its pool on the floor.
    const shown = !(this.deliveries.cinema?.camera.weight > 0);
    for (const [id, shaft] of this.shafts) {
      const visual = grenades.live.get(id);
      if (!live.includes(id) || !visual) {
        if (shaft.cargo?.incoming === shaft) {
          shaft.cargo.visible = false;
          shaft.cargo.incoming = null;
        }
        shaft.cargo = undefined;
        this.releaseShaft(shaft.group);
        this.shafts.delete(id);
        continue;
      }
      shaft.age += dt;
      shaft.group.visible = shown;
      shaft.group.position.copy(visual.mesh.position);
      if (shaft.drop && visual.remaining <= shaft.drop.dropSeconds) {
        const { cover, player, ai } = this.combat;
        const caller = shaft.cargo === undefined && ai.players?.find(p => p.eventActor === visual.thrower);
        if (cover.view.incoming(shaft, visual.mesh.position, visual.remaining, (caller || player).yaw))
          ai.audioView?.cue?.("pod:rush", { at: visual.mesh.position });
      }
      // Rises out of the beacon, quickening (so its climb off the ground is seen), then breathes.
      const rise = Math.min(1, shaft.age / BEACON_RISE) ** 2;
      shaft.group.scale.set(1 + 0.12 * Math.sin(shaft.age * 18), rise, 1 + 0.12 * Math.sin(shaft.age * 18));
    }
  }
  updateCasts(dt, casts) {
    this.slipstream?.clear();
    this.ventGlow?.clear();
    for (const slot of this.orbitalSlots) slot.group.visible = false;
    for (const [c, scope] of this.scopes) if (!casts.includes(c)) {
      scope.hide();
      this.scopes.delete(c);
      this.flashed.delete(c);
      for (const shell of c.shells ?? EMPTY) this.charged.delete(shell);
    }
    for (const c of casts) {
      const descent = c.call.run?.descent;
      if (descent) {
        if (c.age < descent.seconds) {
          falling.copy(c.at).y += descentHeight(descent, c.age);
          this.deliveries.transit?.fall(falling, c.age / descent.seconds, descent.wake);
        }
        continue;
      }
      if (c.call.orbital) {
        this.orbitals.get(c.kind)?.[c.owner ?? 0]?.update(c, this.render.camera.position,
          this.combat.grenades.view.fx.particles, this.slipstream, this.combat.ai.audioView, this.ventGlow);
        continue;
      }
      let scope = this.scopes.get(c);
      if (!scope) {
        scope = this.scopeSlots.get(c.kind)?.[c.owner ?? 0];
        if (!scope) continue;
        scope.startAt(c.at, this.render.worldUI);
        this.scopes.set(c, scope);
      }
      scope.update(c, this.render.worldUI);
      // The call's white-outs, each once.
      const flashes = c.call.flashes ?? EMPTY;
      let done = this.flashed.get(c) ?? 0;
      while (done < flashes.length && c.age >= flashes[done]) { this.flash(); done++; }
      this.flashed.set(c, done);
    }
    const dpr = Math.min(devicePixelRatio, 2);
    this.slipstream?.flush();
    this.ventGlow?.flush();
    this.scopeLayers.frame(innerWidth * dpr, innerHeight * dpr, dpr);
    this.skyShots?.update(dt, casts, this.render.camera);
    this.flyovers.update(casts, this.render.camera);
    this.updateLasers(casts);
  }
  // A shell's laser narrows onto its spot over its warn time, slams down
  // past its width at the hit and settles. A growing shell holds its beam
  // through the charge until its burst; only then does the LASER.after fade
  // begin. Its ground blast grows alongside it (beam-blast-fx.js hold).
  updateLasers(casts) {
    const frame = ++this.frame, camera = this.render.camera.position;
    this.beams.clear();
    // The map repeats every 1 in offset: kept within one repeat (shader-basics.js time).
    this.flow.offset.y = shaderTimePhase(1 / LASER.flow) * LASER.flow;
    for (const c of casts) for (const shell of c.shells ?? EMPTY) {
      if (shell.warn === undefined) continue; // no laser: a plane's shell (flyover-view.js)
      const hit = shell.hit ?? shell.time, hold = shell.time - hit,
        since = c.age - (hit - shell.warn);
      if (since < 0 || c.age > shell.time + LASER.after) continue;
      let group = this.lasers.get(shell);
      if (!group) {
        group = this.shaft(shell.grow ? "flagship" : "laser");
        if (!group) continue;
        group.position.set(shell.at.x, shell.at.y, shell.at.z);
        lean.set(c.at.x - camera.x, 0, c.at.z - camera.z).normalize().multiplyScalar(LASER.lean);
        group.quaternion.setFromUnitVectors(UP, lean.setY(1).normalize());
        this.lasers.set(shell, group);
      }
      if (shell.grow && c.age >= hit && c.age < shell.time && !this.charged.has(shell)) this.charge(shell, c.kind);
      const w = (shell.blast ? LASER.blast : 1) * (shell.grow ? LASER.flagship : 1), after = since - shell.warn,
        fade = Math.max(0, after - hold) / LASER.after,
        k = after < 0 ? 0.35 + 0.65 * (since / shell.warn)
          : (1 + LASER.slam * Math.exp(-after * LASER.settle)) * Math.max(0, 1 - fade ** 2);
      group.userData.slot.frame = frame;
      group.scale.set(k * w, 1, k * w);
      this.beams.add(group.position, group.quaternion, group.scale, shell.grow ? flagshipTint : this.materials.strike.core.color, 1,
        shell.grow ? 1 : 0, shell.time);
      this.updateStream(group, since);
    }
    this.beams.flush();
    for (const [shell, group] of this.lasers)
      if (group.userData.slot.frame !== frame) {
        this.releaseShaft(group);
        this.lasers.delete(shell);
      }
    this.marks.update(casts);
  }
  updateStream(group, age) {
    const stream = group.userData.stream;
    if (!stream) return;
    // Along the shaft; the beam's width pulse must not fatten the lines.
    // Only their positions follow its radius.
    streamUnscale.makeScale(1 / Math.max(0.0001, group.scale.x), 1, 1 / Math.max(0.0001, group.scale.z));
    group.worldToLocal(streakEye.copy(this.render.camera.position));
    for (let i = 0; i < stream.particles.length; i++) {
      const p = stream.particles[i];
      // Local +Y is the sky even for a tilted beam. Wrap only at the ends;
      // taper there so a spark never visibly jumps back up the shaft.
      const u = (p.phase + age * LASER.flow / this.flow.repeat.y) % 1, y = (1 - u) * SHAFT.height,
        fade = Math.min(1, u * 12, (1 - u) * 12, group.scale.x);
      streakTransform.scale.set(p.width * fade, p.length * fade, p.width * fade);
      streakTransform.updateMatrix();
      streakTransform.matrix.premultiply(streamUnscale).setPosition(p.x, y, p.z);
      stream.mesh.setMatrixAt(i, streakTransform.matrix);
      // The band turns round the shaft's axis to face the eye.
      glowTransform.rotation.y = Math.atan2(streakEye.x - p.x, streakEye.z - p.z);
      glowTransform.scale.set(p.width * STREAM.glow * fade, p.length * STREAM.glowLength * fade, 1);
      glowTransform.updateMatrix();
      glowTransform.matrix.premultiply(streamUnscale).setPosition(p.x, y, p.z);
      stream.glow.setMatrixAt(i, glowTransform.matrix);
    }
    stream.mesh.instanceMatrix.needsUpdate = stream.glow.instanceMatrix.needsUpdate = true;
  }
  charge(shell, kind) {
    this.charged.add(shell);
    this.combat.grenades.view.beamFx.spawn(this.chargeAt.copy(shell.at), shell.blast.radius, false, undefined,
      this.floorAt, this.chargeParts.get(kind));
    soundCharge(this.combat.ai.audioView, shell, CHARGE_PARTS.snap, this.snaps);
  }
  flash() {
    const slot = this.flashSlots[this.nextFlash++ % this.flashSlots.length];
    slot.animation.currentTime = 0;
    slot.animation.play();
  }
  update(dt, state) {
    this.sounds.update(state.open);
    for (const key of state.keys ?? EMPTY) this.sounds.key(key);
    this.updateMenu(state);
    this.callMenu.updateCooldowns(state.cooldowns);
    this.deliveries.transit?.update(dt);
    this.updateShafts(dt, state.live);
    this.updateCasts(dt, state.casts);
    this.deliveries.update(state.deliveries ?? EMPTY);
    this.fleet.update(state.fleets, actorFrame(this.combat.player).position);
  }
  dispose() {
    (this.dock ?? this.menu).remove();
    this.sounds.dispose();
    this.cooldownBox.remove();
    this.scopeLayers.dispose();
    this.skyShots?.dispose();
    this.flyovers.dispose();
    this.slipstream?.dispose();
    this.ventGlow?.dispose();
    for (const slot of this.orbitalSlots) slot.dispose();
    for (const slot of this.flashSlots) { slot.animation.cancel(); slot.element.remove(); }
    for (const group of this.shaftSlots) {
      group.userData.stream?.mesh.dispose();
      group.userData.stream?.glow.dispose();
      group.removeFromParent();
    }
    this.marks.dispose();
    this.beams.dispose();
    this.fleet.dispose();
    this.deliveries.transit?.dispose();
    this.deliveries.dispose();
    this.coreGeometry.dispose();
    this.sleeveGeometry.dispose();
    this.streakGeometry.dispose();
    this.streakMaterial.dispose();
    this.glowGeometry.dispose();
    this.glowMaterial.map.dispose();
    this.glowMaterial.dispose();
    for (const m of Object.values(this.materials)) { m.core.dispose(); m.sleeve.dispose(); }
    for (const m of Object.values(this.pools)) m.dispose();
    this.flow.dispose();
  }
}
