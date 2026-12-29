import { createSimulation } from "../../rules/simulation/create-simulation.js";
import { ViewEvents } from "../../rules/simulation/view-events.js";
import { TraversalRuntime } from "../../rules/game/traversal-runtime.js";
import { Lifecycle } from "../../engine/lifecycle.js";
import { createWorkerMirror } from "./worker-mirror.js";
import { mountGreybox } from "../world/greybox.js";
import { Ragdolls } from "../actors/ragdolls.js";
import { gameFor } from "../../content/games/index.js";
import { BattleMusic } from "../audio/battle-music.js";

export class TraversalMode {
  constructor(map, render, canvas, session, onExit, { enemyAppearanceFactory, playerAppearances, preparing = false, workerBoot = null, coop, onCoop, onTitle } = {}) {
    this.workerBoot = workerBoot;
    Object.assign(this, { map, render, canvas, preparing, coop, onCoop, onTitle });
    this.events = new ViewEvents();
    this.viewLifecycle = new Lifecycle();
    this.runtimeView = this.createRuntimeView();
    this.runtime = new TraversalRuntime({ events: this.events, frameInput: { movement: { yaw: 0 }, near: 0 } });
    try { this.initialize(session, onExit, enemyAppearanceFactory, playerAppearances); }
    catch (error) {
      try { this.dispose(); } catch (cleanupError) { console.warn("[REEDLINE RAID CLEANUP]", cleanupError); }
      throw error;
    }
  }
  prepareFirstDraw() {
    if (!this.player.rolling)
      this.player.view.pose(this.player.crouched ? "crouch" : "idle", this.player.phase, {});
    this.fluidDissolve?.warm(this.player.root);
    // A camera with its own place (the third-person rig) takes it first, so
    // the first draw and its shaders see what the raid will.
    this.aimFollowCamera.prepareDraw?.(this);
    this.drawPreparedFrame();
  }
  initialize(session, onExit, enemyAppearanceFactory, playerAppearances) {
    const { map, render, canvas } = this;
    const setupTimings = this.setupDiagnostics() ? {} : null;
    let setupMark = setupTimings ? performance.now() : 0;
    const markSetup = name => {
      if (!setupTimings) return;
      const now = performance.now();
      setupTimings[name] = Number((now-setupMark).toFixed(2));
      setupMark = now;
    };
    if (map.extraLootRoot) {
      if (session.raid?.populationRevision === 2)
        map.root.add(map.extraLootRoot);
      else map.extraLootRoot.removeFromParent();
    }
    this.query = this.workerBoot?.query || this.createWorldQuery(map);
    markSetup("worldQuery");
    // A raid's ragdolls: the view's own physics world (view/actors/ragdolls.js), pools filled once the models load.
    this.ragdolls = this.viewLifecycle.add(new Ragdolls(this.query, map));
    this.input = this.createGameInput(canvas);
    this.input.active = !this.preparing;
    const assemble = this.workerBoot ? createWorkerMirror : createSimulation;
    assemble({ map, world: this.query, session, target: this, seed: 1, onExit, boot: this.workerBoot, setup: {
      player: (_, i) => this.createPlayerView(render, playerAppearances?.[i]),
      playerReady: () => {
        this.actor = this.player.model;
        markSetup("player");
        this.createLightShowcase?.();
        this.visibility = this.createVisibility(map);
        this.visibility.linkDoors(this.query);
        markSetup("visibilityMaterials");
        this.addPlayerToScene();
      },
      ai: () => this.createAIView(render, enemyAppearanceFactory),
      actors: () => {
        markSetup("ai");
        this.runEventFrame();
        this.createSoundAndReveal(render);
        this.visibility.updateRooms(this.player.motion.transform.position);
      },
      combat: () => this.createCombatView(render),
      combatReady: () => {
        markSetup("combat");
        this.fluidDissolve = this.createDissolve(render);
      },
      support: () => this.createSupportCalls(render),
      lifecycle: () => { if (map.indoor) this.viewLifecycle.add(this.createIndoorLighting(map, render)); },
      inventory: () => this.createInventoryView(this.worker?.viewSession || session),
      mission: () => this.createMissionView(session),
    } });
    this.visibility.updateRooms(this.player.motion.transform.position);
    markSetup("inventoryMission");
    this.frameProfile = this.input.diagnostics ? { vision: 0, ai: 0, combat: 0, movedDistance: 0 } : null;
    this.clickMovement = false;
    this.createDestinationMarker();
    this.runtime.message = "";
    this.runtime.messageTime = 0;
    this.runEventFrame();
    this.createTraversalCamera(session, setupTimings, markSetup);
    if (this.worker) this.ai.playerVision = this.vision;

    this.createTraversalScene();
    mountGreybox(render, map, this.query);
    this.createTraversalHud(onExit);
    const music = gameFor(map.id).battleMusic;
    if (music) this.ai.audioView.music = this.viewLifecycle.add(new BattleMusic(this, music));
    // Restored drops and their stencil wrappers must exist for resource
    // warmup, before the first presentation/visibility draw.
    this.inventory.syncDroppedVisuals();
    this.runEventFrame();
    canvas.style.cursor = "none";
  }
  get zoneActive() { return this.runtime.zoneActive; }
  get elapsed() { return this.runtime.elapsed; }
  toast(message) { this.runtime.toast(message); }
  whistle() { this.runtime.whistle(); }
  chooseDestination(click) { this.runtime.chooseDestination(this.destinationRay(click)); }
  zoom(delta) { (this.input.wheel ||= []).push(delta); }
  easeZoom(dt) { this.runtime.easeZoom(dt); }
  update(dt) {
    if (this.worker) { this.worker.update(dt); return; }
    if (dt === 0) { this.runEventFrame(); return; }
    this.runEventFrame(this.steps(dt, { preparing: this.preparing, paused: this.paused,
      performanceRoute: this.performanceRoute, frameProfile: this.frameProfile, clickMovement: this.clickMovement }));
    if (!this.preparing && !this.paused) {
      this.viewLifecycle.tick(dt);
      this.updateDissolve(dt);
    }
    this.snapshot.fill();
    this.refreshMapSwitches?.();
    this.updateDissolveVisibility();
  }
  dispose() { return this.disposeView(); }
}
