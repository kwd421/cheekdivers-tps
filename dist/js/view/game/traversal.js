import { actorFrame } from "./actor-snapshot.js";
import { captureCombatInput } from "../combat/frame-input.js";
import { applyAimPointer } from "./player-input.js";
import { drainViewFrame } from "./view-events.js";
import { TraversalMode as TraversalRules } from "./traversal-assembly.js";
import { traversalUiMethods } from "../../ui/game/traversal.js";
import { RaidInventoryView } from "../../ui/inventory/raid-inventory-view.js";
import { MissionView } from "../campaign/mission-view.js";
import { createCombatPorts } from "../combat/combat-view.js";
import { applyMapEnvironment } from "../../engine/game/world-lifecycle.js";
import { AISystemView } from "../ai/system-view.js";
import { PlayerView } from "../actors/player-view.js";
import * as THREE from "three";
import { WorldQuery } from "./world-query.js";
import { PlayerVision } from "./player-vision.js";
import { WorldVisibility } from "./visibility.js";
import { PlayerOcclusionReveal } from "./player-occlusion-reveal.js";
import { playerAppearance } from "../actors/appearances.js";
import { gameFor } from "../../content/games/index.js";
import { GameInput } from "./input.js";
import { AimFollowCamera } from "./aim-follow-camera.js";
import { TpsCamera, thirdPersonView } from "./tps-camera.js";
import { solidPast } from "../../rules/simulation/aim-ray.js";
import { GAMEPLAY_CAMERA_SIZE, GAMEPLAY_CAMERA_ELEVATION } from "./gameplay-camera-scale.js";
import { mapFor } from "../../content/campaign/definitions.js";
import { attachOutlines } from "../../engine/render/actors/outline.js";
import { SupportCallsView } from "../combat/support-calls-view.js";
import { batchStaticMeshes, pruneEmptyGroups } from "../../engine/core/static-batch.js";
import { StaticShadowCache } from "../../engine/core/shadow-cache.js";
import { IndoorLighting } from "./indoor-lighting.js";
import { disposeRuntimeObjects } from "../core/runtime-objects.js";
import { disposeNameLabels } from "../../engine/ui/actors/name-label.js";
import { createFluidDissolve } from "../fx/fluid-dissolve.js";
import { MapLessons } from "../../ui/game/map-lessons.js";
import { SoundRings } from "./sound-rings.js";
import { traversalCameraMethods } from "./traversal-controls.js";
import { CameraFraming } from "./camera-framing.js";
import { animateVehicles } from "../world/vehicle-rig.js";
import { TyreMarks } from "../world/vehicle-marks.js";
import { occupiedSeat } from "../../rules/game/vehicle-drive.js";
import { seatOnPalm } from "../actors/palm-rider.js";
import { riderSeat } from "../world/vehicle-gait.js";
export const traversalViewMethods = {
  runEventFrame(steps) { return drainViewFrame(this, steps); },
  addPlayerToScene() { this.render.scene.add(this.player.root); },
  // Ridden in view (spec.rider): her hips on its seat as it moves, facing its way.
  seatRider(dt) {
    for (const player of this.players) {
      const mount = player.mounting || player.vehicle;
      if (!player.dead && mount?.spec.rider?.palm) {
        const rig = this.query.vehicleViews.get(mount)?.userData.rig;
        if (rig?.legs.palm) seatOnPalm(player, mount, rig);
        continue;
      }
      const seat = occupiedSeat(player);
      if (seat && (seat.role !== "driver" || seat.steering) && !player.dead)
        player.view.seatRider(seat, this.query.vehicleViews.get(player.vehicle)?.userData.rig, dt);
    }
    const v = this.player.vehicle, seat = v?.spec.rider && !v.spec.rider.palm && riderSeat(this.query.vehicleViews.get(v), this.riderPosition ||= new THREE.Vector3());
    if (!seat) return;
    seat.y -= v.spec.rider.hip;
    this.player.root.position.copy(seat);
    this.player.root.rotation.y = (v.displayPose ?? v).yaw;
  },
  updateDissolve(dt) { this.fluidDissolve.update(dt, this.render.camera); },
  updateDissolveVisibility() {
    // The effect hides the player while it plays (and shows it after a reverse).
    if (this.combat.dissolveHidden) this.player.root.visible = false;
  },
  destinationRay(click) {
    const { origin, direction } = this.render.worldUI.rayIn(this.canvas.getBoundingClientRect(), click.x, click.y, this.player.raycaster.ray);
    return { origin: { x: origin.x, y: origin.y, z: origin.z },
      direction: { x: direction.x, y: direction.y, z: direction.z } };
  },
  createDestinationMarker() {
    const { render } = this;
    this.destinationMarker = new THREE.Mesh(
      new THREE.RingGeometry(0.32, 0.4, 32),
      new THREE.MeshBasicMaterial({
        color: 0xa3dfb0,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    this.destinationMarker.rotation.x = -Math.PI / 2;
    this.destinationMarker.visible = false;
    render.scene.add(this.destinationMarker);
  },
  createTraversalCamera(session, setupTimings, markSetup) {
    const { map, render } = this;
    const perspective = render.cameras.perspective;
    this.saved = {
      size: render.size,
      target: render.target.clone(),
      yaw: render.yaw,
      elevation: render.elevation,
      fov: perspective.fov,
    };
    render.yaw = map.observerCamera?.yaw ?? map.cameraYaw ?? Math.PI * 0.24;
    render.elevation = map.observerCamera?.elevation ?? GAMEPLAY_CAMERA_ELEVATION;
    // The wheel zoom carries over between the shelter and raids.
    render.size = map.observerCamera
      ? (map.observerCamera.size ?? 24)
      : (render.gameplaySize ?? GAMEPLAY_CAMERA_SIZE) * this.cameraScale;
    if (this.cameraScale !== 1)
      perspective.fov = THREE.MathUtils.radToDeg(2 * Math.atan(
        Math.tan(THREE.MathUtils.degToRad(perspective.fov) / 2) * this.cameraScale));
    this.runtime.zoomGoal = render.size;
    this.runtime.baseElevation = render.elevation;
    render.resize();
    render.target.copy(this.actor.root.position).y += 0.8;
    if (map.observerCamera) render.target.fromArray(map.observerCamera.at);
    // Third person (docs/tps-camera.md): the camera stops at what stops bullets
    // and keeps over the ground as it is drawn.
    this.thirdPerson = thirdPersonView(map);
    this.aimFollowCamera = this.thirdPerson
      ? new TpsCamera(render, { query: this.query, solid: solidPast(this, true), ground: map.root?.userData.groundSurfaceHeight ?? null })
      : new AimFollowCamera(render);
    this.aimFollowCamera.framing = this.cameraFraming = new CameraFraming();
    // A camera that runs its own view (the third-person rig, tps-camera.js)
    // replaces the top-down camera's steps in the raid's view with its own.
    const air = this.aimFollowCamera.n?.air;
    render.setHorizon(air ? { ...air, ...map.sceneLook?.air } : null);
    Object.assign(this.runtimeView, this.aimFollowCamera.viewSteps?.(this, this.runtimeView));
    // Finish the raid viewport and restored actor transforms before producing
    // the depth textures that remain cached while the player stands still.
    this.player.root.updateWorldMatrix(true, true);
    render.updateCamera();
    markSetup("cameraAndPlayerMatrices");
    this.vision = new PlayerVision(
      map,
      render,
      this.player,
      this.ai.sight,
      session,
      Boolean(setupTimings),
      this.visibility,
    );
    this.reveal.registerBlockers(render.scene);
    for (const weapon of this.combat.weapons.values()) this.reveal.registerBlockers(weapon.model.root);
    markSetup("playerVision");
    if (setupTimings) console.info("[REEDLINE RAID SETUP] " + JSON.stringify(setupTimings));
  },
  createTraversalScene() {
    const { map, render } = this;
    // Ambient contact discs: they ride the actor roots, so they hide with them.
    const { ambient } = this.vision;
    this.player.view.contactDisc = ambient.attachContact(this.player.root);
    attachOutlines(this.player.root);
    this.ai.view.decorate = root => {
      const frame = root.children.find(o => o.userData.contactRadii);
      if (frame) {
        const [x, , z] = frame.userData.contactRadii;
        ambient.attachContact(frame, x * 3.1, z * 3.1);
      } else ambient.attachContact(root);
      attachOutlines(root);
    };
    for (const enemy of this.ai.enemies) this.ai.view.decorate(enemy.root);
    this.ai.onSpawn(enemy => {
      if (!enemy.view.pooled) this.ai.view.decorate(enemy.root);
    });
    // Static world: everything solid except ground, water, grass, foliage
    // (cut away round the player; a hull would stay) and noOutline pieces
    // flush in a wall (a hull pokes out of its faces). Trunks' hulls stop at
    // the trunks' cut (user 2026-11-06).
    attachOutlines(map.root, (o) => o.userData.noOutline || o.userData.visionTerrain || o.userData.water || o.userData.grass ||
      o.userData.foliage || o.userData.staticTerrainChunk);
    this.visibility.cutOutlines(map.root);
    this.staticBatch = batchStaticMeshes(map.root);
    render.applyWorldDetails(map.root);
    if (map.sceneLook) render.sceneLook?.apply(map.root);
    // The foot disc material is shared by the whole crowd. Keep it out of
    // the static map's material pass, including on vehicles under map.root.
    for (const [{ spec }, root] of this.query.vehicleViews) {
      const rig = root.userData.rig;
      if (rig?.wheels.length) rig.contact = ambient.attachContact(root, spec.w * 1.86, spec.d * 1.34);
    }
    this.shadowCache = new StaticShadowCache(render, map);
    pruneEmptyGroups(map.root);
    const half = this.thirdPerson ? 36 : 22;
    this.shadowCache.fade = this.thirdPerson;
    Object.assign(render.sun.shadow.camera, {
      left: -half,
      right: half,
      top: half,
      bottom: -half,
    });
    render.sun.shadow.camera.updateProjectionMatrix();
    render.normalBiasTexels = 1.5;
  },
  drawPreparedFrame() {
    // Presentation only. Never call the dt=0 simulation as a loading step:
    // restored firing windows and melee can still act without advancing time.
    this.runEventFrame();
    const position = this.player.root.position;
    this.render.updateCamera();
    this.render.followSun(position);
    this.visibility.updateRooms(position);
    this.vision.prepareFirstDraw();
    for (const enemy of this.ai.enemies) {
      enemy.root.visible = enemy.visibleToPlayer;
      enemy.model?.setVisualActive(enemy.root.visible);
    }
    this.visibility.update(position, this.render.camera, this.ai.enemies, null, this.cutawayNear());
    this.inventory.updateVisuals();
    this.runEventFrame();
    this.reveal.update();
    this.ai.updateCues();
    this.runEventFrame();
    // Size and draw the feedback canvas under the shield without advancing effects.
    this.combat.feedback.draw();
    this.runEventFrame();
  },
  // Presentation calls get the player's Three position (root), as before the
  // runtime split; the runtime itself reads the numeric actorFrame(player).position.
  createRuntimeView() {
    const at = () => actorFrame(this.players[this.localPlayerIndex]).transform.position;
    this.cameraScale = mapFor(this.map.id).cameraScale ?? 1;
    const camera = { map: this.map, cameraScale: this.cameraScale };
    const view = {
      updateRooms: () => this.visibility.updateRooms(at()),
      rotate: dt => this.player.updateCameraRotation(dt, this.render),
      track: (dt, paused, mapOpen) => paused
        ? this.aimFollowCamera.update(dt, this.render, this.players[this.localPlayerIndex], this.input, this.map.observerCamera, true)
        : this.aimFollowCamera.update(dt, this.render, this.players[this.localPlayerIndex], this.input, this.map.observerCamera, false, mapOpen, true),
      updateCamera: () => this.render.updateCamera(),
      ...this.promptView(),
      aim: dt => {
        if (!this.replayInput) captureCombatInput(this.combat);
        this.combat.browserInput = this.input;
        applyAimPointer(this);
        this.aimFollowCamera.updateZoom(this.render, this.input, this.combat.aim.ads,
          this.combat.aim.profile.zoom, this.combat.aim.aiming);
        if (!this.replayInput) captureCombatInput(this.combat);
      },
      ...this.helpView(),
      destination: (goal, elapsed) => {
        this.destinationMarker.visible = Boolean(goal);
        if (goal) {
          this.destinationMarker.position.set(goal.x, this.query.floorAt(goal.x, goal.z).y + 0.07, goal.z);
          this.destinationMarker.material.opacity = 0.65 + Math.sin(elapsed * 5) * 0.2;
        }
      },
      ...this.interactionView(),
      ...this.passageView(),
      updateButtons: () => this.updateButtons(),
      setCursor: (point, radius) => this.visibility.setCursor(point, radius),
      vision: dt => this.vision.update(dt),
      vehicles: (dt, partySynced = false) => {
        if (this.thirdPerson && !this.worker) this.query.displayVehicles();
        if (!partySynced) for (const member of this.players) member.view.sync(dt);
        animateVehicles(dt, this.vision.daylight ?? 1, this.vehicleGround ||= {
          marks: this.tyreMarks,
          tread: ankle => {
            const at = ankle.getWorldPosition(this.treadAt ||= new THREE.Vector3());
            this.ai.audioView?.cue("step:root", { at });
            this.ai.audioView?.cue("step:leaves", { at });
          },
          height: (x, z) => this.query.floorHeightAt(x, z),
          contact: (x, z) => this.query.surfaceHeightAt(x, z),
          blocked: (from, to, own) => this.ai.sight.traceSolid(from, to, { skip: r => r === own })?.t ?? null,
        });
        this.seatRider(dt);
      },
      followSun: () => this.render.followSun(at()),
      visibility: (position, target) => this.visibility.update(at(), this.render.camera, this.ai.enemies, target, this.cutawayNear()),
      reveal: () => this.reveal.update(),
      feedback: () => this.combat.feedback.draw(),
      ...this.statusView(),
      zoom: delta => {
        camera.zoomGoal ??= this.runtime.zoomGoal;
        traversalCameraMethods.zoomCamera.call(camera, delta);
      },
      easeZoom: (dt, framing) => {
        camera.zoomGoal ??= this.runtime.zoomGoal;
        camera.baseElevation ??= this.runtime.baseElevation;
        traversalCameraMethods.easeZoom.call(camera, dt, framing);
      },
      frame: (framing, dt) => this.cameraFraming.update(framing, dt, this.render),
      zoomSize: () => this.render.size,
      gameplaySize: size => { this.render.gameplaySize = size; },
      resize: size => { this.render.size = size; this.render.resize(); },
      closeUp: (amount, elevation, near) => {
        this.aimFollowCamera.closeUp = amount;
        this.render.elevation = elevation;
        this.render.setNearClear(near);
      },
    };
    camera.view = view;
    return view;
  },
  createWorldQuery(map) { return new WorldQuery(map); },
  setupDiagnostics() { return new URLSearchParams(location.search).has("ai-log"); },
  createGameInput(canvas) { return new GameInput(canvas); },
  createPlayerView(render, appearance = playerAppearance(gameFor(this.map.id))) {
    return new PlayerView(render, (x, z) => this.query.surfaceHeightAt(x, z), appearance, thirdPersonView(this.map));
  },
  createAIView(render, enemyAppearanceFactory) { return new AISystemView(render, enemyAppearanceFactory); },
  createCombatView(render) { return createCombatPorts(render); },
  createDissolve(render) { return createFluidDissolve(render); },
  createSupportCalls(render) {
    const view = new SupportCallsView(this.combat, render, {
      docked: thirdPersonView(this.map), reveal: this.reveal, watching: () => this.aimFollowCamera?.spectating?.squadName,
    });
    const { cinema, staging } = view.deliveries;
    if (cinema && !staging) cinema.canopyFocus = this.visibility.canopyFocus;
    this.viewLifecycle.add({ onDestroy: () => view.dispose() });
    return view;
  },
  createIndoorLighting(map, render) { return new IndoorLighting(map, this.visibility, render); },
  createMapLessons() { return new MapLessons(this); },
  createInventoryView(session) { return new RaidInventoryView(this, session); },
  createMissionView(session) { return new MissionView(this, session); },
  // The screen circle trees and overhead pieces dissolve in (visibility.js):
  // the near circle, or none for a camera that sees past them itself (the
  // third-person rig: on its perspective view the screen circle is a tube
  // down the line of sight).
  cutawayNear() { return this.aimFollowCamera?.cutaway === false ? -1 : this.vision.near; },
  createVisibility(map) { return new WorldVisibility(map); },
  createSoundAndReveal(render) {
    const { map } = this;
    if (this.query.vehicles.some(v => v.spec.wheels?.length)) {
      this.tyreMarks = this.viewLifecycle.add(new TyreMarks(render, this.query,
        (at, x, z, slide, speed) => this.combat.grenades?.view?.fx.particles.skid(at, x, z, slide, speed)));
    }
    const soundRooms = new Set(map.soundRooms || []);
    if (soundRooms.size) this.ai.soundRings = new SoundRings(render.scene, this.player,
      (at) => soundRooms.has(this.visibility.roomAt(at)?.id));
    this.reveal = new PlayerOcclusionReveal(this.player, render);
  },
  disposeView() {
    if (this.disposed) return;
    this.disposed = true;
    // First: a later step that throws must not leave the third-person air on.
    this.render.setHorizon(null);
    this.worker?.dispose();
    this.render.normalBiasTexels = null;
    this.performanceRoute?.dispose();
    if (this.map.extraLootRoot) this.map.root.add(this.map.extraLootRoot);
    this.pauseMenu?.dispose();
    this.mission?.dispose();
    // Hit flashes borrow stencil wrappers as their originals. Release those
    // first, then restore private body/gear materials before their owners exit.
    this.combat?.feedback?.dispose(); // Its later CombatSystem cleanup is idempotent.
    this.reveal?.dispose();
    this.inventory?.dispose();
    this.input?.dispose();
    this.fluidDissolve?.dispose();
    this.ai?.soundRings?.dispose();
    this.lifecycle?.dispose();
    this.viewLifecycle?.dispose();
    for (const player of this.players || []) {
      if (player.partyMelee) this.combat.weaponView.updateMelee(player.partyMelee, player.model, undefined);
      if (player.partyModel) {
        player.model.setWeapon(null);
        this.combat.weaponView.release(player.partyModel);
      }
      if (player.partyOffhand) {
        player.model.setOffhand(null);
        this.combat.weaponView.release(player.partyOffhand);
      }
    }
    this.combat?.dispose();
    this.ai?.dispose();
    this.render.liveInstances.dispose();
    this.render.spatialInstances.dispose();
    disposeNameLabels(this.render.scene);
    disposeRuntimeObjects(this.render.scene);
    this.shadowCache?.dispose();
    this.vision?.dispose();
    this.visibility?.dispose();
    for (const player of this.players || []) player.dispose();
    this.destinationMarker?.removeFromParent();
    this.destinationMarker?.geometry.dispose();
    this.destinationMarker?.material.dispose();
    this.hud?.remove();
    this.canvas.style.cursor = "";
    this.render.sun.position.set(-45, 80, 35);
    this.render.sun.target.position.set(0, 0, 0);
    applyMapEnvironment(this.render, this.map);
    if (!this.saved) return;
    this.render.target.copy(this.saved.target);
    this.render.cameraOffset.set(0, 0, 0);
    this.render.cameraOffsetScale = 1;
    this.render.cameraImpulse = null;
    this.render.camera.zoom = 1;
    this.render.cameras.perspective.fov = this.saved.fov;
    this.render.size = this.saved.size;
    this.render.yaw = this.saved.yaw;
    this.render.elevation = this.saved.elevation;
    this.render.setNearClear(null);
    this.render.resize();
  },
};
export class TraversalMode extends TraversalRules {}
Object.assign(TraversalMode.prototype, traversalViewMethods, traversalUiMethods);
