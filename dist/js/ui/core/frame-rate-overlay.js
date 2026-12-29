import { settings, updateSettings } from "../../rules/settings/settings.js";
import { onSettingsChange } from "../../engine/core/settings.js";
import { FrameRateOverlay as FrameRateDisplay } from "../../engine/ui/frame-rate-overlay.js";
export class FrameRateOverlay extends FrameRateDisplay {
  constructor(canvas) {
    // Off by default; the option "FPS 표시", F8, or ?fps / ?ai-log / ?perf-route shows it.
    const query = new URLSearchParams(location.search);
    const enabled = settings.graphics.fps || ["fps", "ai-log", "perf-route"].some((key) => query.has(key));
    super(canvas, enabled);
    window.addEventListener("keydown", event => {
      if (event.code === "F8" && !event.repeat && !event.ctrlKey && !event.altKey && !event.metaKey) {
        event.preventDefault();
        this.toggle();
      }
    });
    onSettingsChange((s) => { if (s.graphics.fps !== this.enabled) this.setEnabled(s.graphics.fps); });
  }
  toggle() {
    const next = !this.enabled;
    this.setEnabled(next);
    updateSettings((s) => { s.graphics.fps = next; });
  }
}
