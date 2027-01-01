import { DEPLOYABLE } from "../../content/campaign/definitions.js";
import { gameFor } from "../../content/games/index.js";
import { FIELD_FACTION } from "../../content/maps/mapgen/factions/index.js";
import { createKitSession } from "../../rules/simulation/kit-session.js";
import { creationSeal } from "../../engine/render/creation-seal.js";
import { lockDuringGesture } from "../../engine/input/input.js";
import { rawCameraInput, thirdPersonView } from "./tps-camera.js";

// The loading shield stays through the first draw in both views. Only
// top-down raids close and open an iris around the courier.
export const raidLaunchMethods = {
  async beginRaid(id, coop = null, loadout = null) {
    creationSeal.close(); // a raid ended inside a live frame loads the next one
    const { render } = this, game = gameFor(id);
    // A game with its own kit deploys from its ready room, with a session of its own (kit-session.js).
    if (!DEPLOYABLE.includes(id)) return;
    if (!coop && !loadout) return this.openReady(game);
    const session = coop?.session || createKitSession(id, loadout);
    if (coop && this.preparingRaid) this.cancelRaidPreparation();
    const selected = session.raid?.mapId || id;
    if (this.preparingRaid || !DEPLOYABLE.includes(selected)) return;
    if (render.renderer.getContext().isContextLost()) {
      if (!coop) this.openTitle("3D 화면이 복구된 뒤 다시 출격해 주십시오.");
      return;
    }
    this.game = game;
    const previousMode = this.traversal;
    const preparation = {
      controller: new AbortController(), previousMode,
      previousInputActive: Boolean(previousMode?.input.active),
      screen: null, mode: null, initialDraw: null,
    };
    this.preparingRaid = preparation;
    previousMode?.input.blur();
    if (previousMode) previousMode.input.active = false;
    this.frames.resetTiming();
    const { signal } = preparation.controller;
    try {
      const { job } = coop ?? loadout ?? {};
      // The sortie click (or key) locks the mouse now, while its gesture lasts:
      // Chrome's first lock shows its own notice, a ~28 ms frame and ~0.3 s at
      // half rate on a 144 Hz screen (7900 GRE, 2026-11-30); under the loading
      // screen, not at the raid's first click. engine/input/input.js keeps it.
      // Match the active camera profile here and on every later re-lock.
      const thirdPerson = thirdPersonView(selected);
      lockDuringGesture(this.canvas, thirdPerson && rawCameraInput());
      this.showPreparation(thirdPerson ? null : previousMode, preparation, job, coop?.raid?.players?.length);
      await this.waitPreparation(preparation, signal);
      if (this.preparingRaid !== preparation) return;
      const error = session.startRaid(selected);
      if (error) throw new Error(error);
      const setupStart = this.frameDiagnostics ? performance.now() : 0;
      // Reuse only an untouched preview; a played map must still be rebuilt.
      const reusedPreview = !coop && !this.traversal && this.map?.id === selected && !this.map.raidUsed &&
        this.map.faction === FIELD_FACTION && this.map.mission?.job === job;
      await this.loadRaidMap(selected, preparation, reusedPreview, coop?.raid.seed, FIELD_FACTION, job);
      if (this.preparingRaid !== preparation) return;
      const map = this.map;
      map.raidUsed = true;
      const mapReady = this.frameDiagnostics ? performance.now() : 0;
      const looks = await this.prepareRaidActors(preparation, signal, map, session, coop, loadout?.player);
      if (this.preparingRaid !== preparation) return;
      const traversalStart = this.frameDiagnostics ? performance.now() : 0;
      // Use the original courier appearance with its matching rig and hit volumes.
      const traversal = this.traversal = await this.createRaidTraversal(map, render, session, signal, coop, looks, loadout?.player);
      preparation.mode = traversal;
      this.attachPerformanceRoute?.(traversal, selected);
      preparation.map = map;
      this.raidStartDiagnostics?.(selected, reusedPreview, mapReady, setupStart, traversalStart);
      if (!await this.prepareRaidScene(preparation, traversal, signal)) return;
      if (this.preparingRaid === preparation) this.finishRaidPreparation(preparation, true);
    } catch (error) {
      if (this.preparingRaid !== preparation || signal.aborted) return;
      this.finishRaidPreparation(preparation);
      if (!coop) this.returnTitle("출격을 준비하지 못했습니다.");
      console.error(error);
    } finally {
      if (this.preparingRaid === preparation) this.finishRaidPreparation(preparation);
    }
  },
};
