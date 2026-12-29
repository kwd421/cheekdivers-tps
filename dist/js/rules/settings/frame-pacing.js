import { FramePacer } from "../../engine/core/frame-pacing.js";
import { settings } from "./settings.js";
export const framePacer = new class extends FramePacer {
  budget() { return super.budget(settings.graphics.fpsCap); }
  draw(now, lastDraw) { return super.draw(now, lastDraw, settings.graphics.fpsCap); }
}();
