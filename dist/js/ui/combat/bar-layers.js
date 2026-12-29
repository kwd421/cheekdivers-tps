// Painted health-bar layers shared by bars in the same visual state.
import { markPainted } from "../../engine/ui/draw-recorder.js";
const LIMIT = 48;
export class BarLayers {
  constructor() {
    this.frame = 0;
    this.layers = Array.from({ length: LIMIT }, () => {
      const canvas = new OffscreenCanvas(512, 96);
      return { canvas, ctx: canvas.getContext("2d"), state: new Float64Array(9).fill(NaN), used: 0, width: 0, height: 0 };
    });
  }
  // width, height: the picture's size in pixels for this state.
  take(state, paint, width, height) {
    let layer = this.layers[0];
    for (const candidate of this.layers) {
      let i = 0;
      while (i < state.length && candidate.state[i] === state[i]) i++;
      if (i === state.length) {
        candidate.used = ++this.frame;
        return candidate;
      }
      if (candidate.used < layer.used) layer = candidate;
    }
    const { canvas, ctx } = layer;
    layer.used = ++this.frame;
    layer.state.set(state);
    layer.width = width;
    layer.height = height;
    if (layer.width > canvas.width || layer.height > canvas.height) {
      canvas.width = Math.max(layer.width, canvas.width);
      canvas.height = Math.max(layer.height, canvas.height);
    }
    ctx.resetTransform();
    ctx.clearRect(0, 0, layer.width, layer.height);
    paint(ctx, state);
    markPainted(canvas);
    return layer;
  }
}
