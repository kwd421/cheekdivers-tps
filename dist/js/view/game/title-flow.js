import { creationSeal } from "../../engine/render/creation-seal.js";
import { disposeWorld } from "../../engine/game/world-lifecycle.js";
import { showTitle } from "../../ui/game/title-screen.js";

export const titleMethods = {
  deployFailed(text) { return this.returnTitle(text || "출격을 준비하지 못했습니다."); },
  openTitle(notice) {
    this.title?.close();
    this.title = showTitle({ deck: this.game.kit.deck, onStart: () => this.openGame() });
    if (notice) this.coopNotice(notice);
  },
  openGame() {
    this.title = null;
    this.openReady(this.game);
  },
  // A raid can end inside its own step (a fall): the world goes after the frame.
  async returnTitle(notice) {
    await null;
    this.leaveWorld();
    this.openTitle(notice);
  },
  leaveWorld() {
    creationSeal.close();
    this.cancelRaidPreparation();
    this.clearWorld();
    this.ready?.close();
  },
  clearWorld() {
    // Only after the last draw. Shader programs and buffers are still
    // owned by their normal material and geometry lifetimes.
    if (this.map) this.render.renderer.releaseVertexArrays?.();
    this.traversal?.dispose();
    this.traversal = null;
    disposeWorld(this.render, this.map);
    this.map = null;
    if (globalThis.__REEDLINE_DEV_API__) this.shaderGuard.disarm(); // Play is over.
    this.ui.innerHTML = "";
    this.ui.classList.remove("walking", "model-only");
  },
};
