
// ScreenFlow methods. The loading shield between screens
// (core/raid-render-warmup.js): at most one preparation, this.preparingRaid.
// Finishing hands input to the new mode (activate), or disposes a half-built
// raid and gives input back.
export const preparationMethods = {
  finishRaidPreparation(preparation, activate = false) {
    if (this.preparingRaid !== preparation) return;
    if (activate && (preparation.mode !== this.traversal || preparation.map !== this.map ||
        this.render.renderer.getContext().isContextLost()))
      throw new Error("출격 화면이 변경되었거나 3D 화면이 끊겼어.");
    this.preparingRaid = null;
    preparation.controller.abort();
    const mode = preparation.mode;
    try {
      if (activate && mode === this.traversal) {
        mode.preparing = false;
        mode.input.resetInput(true);
        mode.input.active = !mode.paused && !mode.player.dead;
      } else if (mode && mode === this.traversal) {
        try { mode.dispose(); }
        finally { this.traversal = null; this.ui.classList.remove("walking"); }
      } else if (preparation.previousMode === this.traversal) {
        preparation.previousMode?.input.blur();
        if (preparation.previousMode)
          preparation.previousMode.input.active = preparation.previousInputActive;
      }
    } catch (error) {
      console.warn("[REEDLINE RAID CLEANUP]", error);
    } finally {
      this.hidePreparation(preparation, activate, mode);
      this.frames.resetTiming();
    }
  },
  cancelRaidPreparation() {
    if (this.preparingRaid) this.finishRaidPreparation(this.preparingRaid);
  },
};
