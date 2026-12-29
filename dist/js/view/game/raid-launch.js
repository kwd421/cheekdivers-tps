import { showRaidPreparation, loadCounted } from "../../ui/game/raid-preparation.js";
import { paintRaidPreparation, waitForRaidPreparation, prepareFieldDocument, prepareRaidRender } from "../core/raid-render-warmup.js";
import { warmShortHealthBars } from "../../ui/combat/health-bar-warmup.js";
import { warmPanels } from "../../ui/game/panel-warmup.js";
import { modelPropsReady } from "../world/map-factories.js";
import { raidPreloads, playerAppearance } from "../actors/appearances.js";
import { kitEquipment } from "../actors/weapon-model-rules.js";
import { modelPreloads } from "../../content/world/model-preloads.js";
import { gameFor } from "../../content/games/index.js";
import { contentText } from "../../content/pack.js";
import { decodeLoadout } from "../../rules/simulation/loadout.js";
import { TraversalMode } from "./traversal.js";
import { IrisWipe } from "../../engine/game/iris-wipe.js";
import { SimulationWorker } from "./worker-client.js";
import { settings } from "../../rules/settings/settings.js";
import { CoopReplica } from "../net/coop-replica.js";
import { loadRaidPhysics } from "../../engine/physics.js";
import { PACK_ID } from "../../content/pack.js";
import { mapSeed } from "./map-review.js";

export const raidLaunchViewMethods = {
  showPreparation(previousMode, preparation, job, crew) {
    const { render } = this;
    // Start the shared physics asset while the iris, map and actors load.
    // createRaidTraversal joins the same memoized load before using it.
    loadRaidPhysics();
    preparation.screen = showRaidPreparation(previousMode ? IrisWipe.anchor(render, previousMode.player.root) : null, this.game?.kit, job, crew);
  },
  async waitPreparation(preparation, signal) {
      await waitForRaidPreparation(preparation.screen.closed, signal);
      await paintRaidPreparation(signal);
  },
  async loadRaidMap(selected, preparation, reusedPreview, seed, faction, job) {
    if (!reusedPreview) {
      // This worker bundles the base pack. Injected packs keep their own
      // factories and rule tables in this realm, as does the map editor.
      const url = this.mapFactories[selected]?.generatorWorker;
      let preparedDocument;
      if (url && PACK_ID === "base") {
        seed = mapSeed(seed) ?? ((Math.random() * 1e9) | 0);
        preparedDocument = await prepareFieldDocument(url, seed, faction, preparation.controller.signal, job);
        if (this.preparingRaid !== preparation) return;
      }
      this.loadMap(selected, preparation, seed, faction, preparedDocument, job);
    }
    this.setRoofs(true);
  },
  async prepareRaidActors(preparation, signal, map, session, coop, player) {
      // Hit flash and the behind-wall reveal enroll the body mesh at raid start.
      // Bar shares: characters to 15%, models to 30%, the warmup to 95%, the first draw the rest.
      // Keep the roster's order. The guest mirror moves its own player to
      // the front only after it has bound each view to its snapshot row.
      const game = gameFor(map.id);
      const looks = coop && game.kit?.players
        ? coop.raid.players.map(({ pick }) => playerAppearance(game, decodeLoadout(game.kit, pick)?.player))
        : [playerAppearance(game, player)];
      const { loads, inOrder, roster } = raidPreloads(map, looks);
      await loadCounted(preparation, "캐릭터 불러오는 중", loads, inOrder, [0.02, 0.15]);
      // GLB props (and a map's own scene, map.ready) are in place before the render warmup.
      const gear = roster && kitEquipment(map, session, coop);
      // A finite field roster has no later boss phases or pattern bodies.
      const calls = coop ? game.kit?.calls : session?.raid?.calls;
      const models = gear ? modelPreloads([...gear, ...roster.weapons], { calls, weaponLooks: roster.weaponLooks }) : undefined;
      await loadCounted(preparation, "모델 불러오는 중", [() => map.ready, () => modelPropsReady(map.root, models)], true, [0.15, 0.3]);
      await paintRaidPreparation(signal);
      return looks;
  },
  async createRaidTraversal(map, render, session, signal, coop, looks, player) {
      const query = new URLSearchParams(location.search);
      const localTools = globalThis.__REEDLINE_DEV_API__ && (query.has("manual-clock") || query.has("mainthread"));
      const forceWorker = query.has("simworker");
      let workerBoot = null;
      const leave = (_index, ended, report) => report ? exit(ended.history.at(-1)?.type, report)
        : coop ? this.finishCoopRaid("협동 출격을 종료했습니다.") : this.returnTitle();
      const portal = gameFor(map.id).rules.extraction?.portal;
      const exit = (result, report) => {
        if (report && this.game.kit?.deck)
          return this.showReport(report, coop, player);
        if (!coop) return this.returnTitle();
        const ok = result === "extracted";
        return this.finishCoopRaid(portal ? contentText(ok ? "mission.viaPortal" : "mission.recalled")
          : (ok ? "탈출했습니다." : "쓰러졌습니다."), true);
      };
      try {
        // The raid's physics world is built with the raid (rules/game/raid-physics.js);
        // a co-op guest builds its own for its predicted walk, so it waits first.
        const physicsLoad = loadRaidPhysics();
        if (coop?.index) await waitForRaidPreparation(physicsLoad, signal);
        try {
          if (coop?.index) workerBoot = new CoopReplica(map, session, coop.room, coop.index);
          else if (coop || forceWorker || settings.graphics.simworker && !localTools)
            workerBoot = new SimulationWorker(map, session, coop ?
              { authority: coop.authority, players: coop.players, seed: coop.raid.seed } : undefined);
          if (workerBoot) await waitForRaidPreparation(workerBoot.ready, signal);
        } catch (error) {
          workerBoot?.dispose();
          workerBoot = null;
          if (signal?.aborted || coop || forceWorker) throw error;
          console.warn("Simulation Worker could not start", error);
        }
        await waitForRaidPreparation(physicsLoad, signal);
        signal?.throwIfAborted();
        if (workerBoot) {
          workerBoot.onExit = exit;
          workerBoot.onFailure = coop ? () => this.finishCoopRaid("출격 연결을 유지하지 못했습니다.") : leave;
        }
        const traversal = this.traversal = new TraversalMode(map, render, this.canvas, session, leave,
          { preparing: true, workerBoot, coop, playerAppearances: looks });
        this.traversalDiagnostics?.(traversal);
        return traversal;
      } catch (error) { workerBoot?.dispose(); throw error; }
  },
  async prepareRaidScene(preparation, traversal, signal) {
    const { render, ui } = this;
      ui.classList.add("walking");
      const base = ui.querySelector("#base-open");
      if (base) base.hidden = true;
      preparation.screen.setStage("셰이더 컴파일 중…", 0.3);
      await paintRaidPreparation(signal);
      if (this.preparingRaid !== preparation) return;
      // The signal aborts whenever this preparation stops being current.
      if (!await prepareRaidRender(render, traversal.vision.depth,
          [...traversal.combat.weapons.values()].map(weapon => weapon.model.root), signal,
          { stage: (text, share) => preparation.screen.setStage(text, 0.3 + 0.65 * share),
            raid: traversal, spawnModels: () => traversal.ai.view.prepareSpawnModels(traversal) })) return false;
      // Every loaded look's ragdolls, built now, never during the raid (view/actors/ragdolls.js).
      traversal.ragdolls?.prepare();
      await waitForRaidPreparation(Promise.all([traversal.ai.audioView.prepared, traversal.ready]), signal);
      if (traversal.coop) {
        preparation.screen.setStage("다른 참가자 기다리는 중…", 0.95);
        const party = traversal.coop.authority ?? traversal.worker;
        await waitForRaidPreparation(party.waitForParty(), signal);
      }
      preparation.screen.endArt(!traversal.thirdPerson);
      await warmShortHealthBars(traversal.combat.hudView.vitalsHud, () =>
        warmPanels(preparation.screen.element, [traversal.pauseMenu.panel, document.querySelector(".call-menu"),
          traversal.combat.hudView.hud, traversal.combat.hudView.extractBar], async () => {
          await paintRaidPreparation(signal);
          await paintRaidPreparation(signal);
        }));
      preparation.screen.setStage("첫 화면 그리는 중…", 0.95);
      await waitForRaidPreparation(new Promise((resolve, reject) => {
        preparation.initialDraw = { resolve, reject };
      }), signal);
    return true;
  },
};
