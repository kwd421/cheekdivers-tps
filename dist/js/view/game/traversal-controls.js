import { clamp } from "../../engine/lib/math/scalar.js";
import { GAMEPLAY_CAMERA_ZOOM_MIN, GAMEPLAY_CAMERA_ZOOM_MAX, GAMEPLAY_CAMERA_CLOSE_START, CLOSE_UP } from "./gameplay-camera-scale.js";
// Wheel zoom easing rate (1/s).
const ZOOM_EASE = 10;
export const traversalCameraMethods = {
  zoomCamera(delta) {
    this.zoomGoal = clamp(
      this.zoomGoal * Math.exp(delta * 0.001),
      this.map.observerCamera ? 28 : GAMEPLAY_CAMERA_ZOOM_MIN,
      this.map.observerCamera ? 52 : GAMEPLAY_CAMERA_ZOOM_MAX * this.cameraScale,
    );
    if (!this.map.observerCamera) this.view.gameplaySize(this.zoomGoal / this.cameraScale);
  },
  // framing: the camera framing held this frame (camera-framing.js), or null;
  // blended over the wheel's size and the base elevation.
  easeZoom(dt, framing = null) {
    this.freeSize ??= this.view.zoomSize();
    if (Math.abs(this.freeSize - this.zoomGoal) > 0.0001)
      this.freeSize += (this.zoomGoal - this.freeSize) * (1 - Math.exp(-dt * ZOOM_EASE));
    const frame = this.view.frame(framing, dt), size = frame.blend("size", this.freeSize);
    if (Math.abs(size - this.view.zoomSize()) > 0.0001) this.view.resize(size);
    // Past the former zoom-in limit the camera closes on the head and
    // swoops down toward a level view.
    if (this.map.observerCamera) return;
    const base = frame.blend("elevation", this.baseElevation);
    const k = clamp((GAMEPLAY_CAMERA_CLOSE_START - size) /
      (GAMEPLAY_CAMERA_CLOSE_START - GAMEPLAY_CAMERA_ZOOM_MIN), 0, 1);
    const closeUp = k * k * (3 - 2 * k);
    const swoop = Math.expm1(CLOSE_UP.curve * k) / Math.expm1(CLOSE_UP.curve);
    this.view.closeUp(closeUp, base + (CLOSE_UP.elevation - base) * swoop, k > 0 ? CLOSE_UP.clear : null);
  },
};
