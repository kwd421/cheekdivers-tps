// Stacked full-screen 2D canvases, one per layer (Unity's nested canvases):
// each layer is drawn into a DrawRecorder every frame and its real canvas is
// cleared and repainted only when what it drew changed. A layer that drew
// nothing is hidden, so the browser does not composite an empty screen.
// A layer whose picture changed DYNAMIC_AFTER frames running (overhead bars
// in a fight, Unity's dynamic canvas) is drawn straight onto its canvas for
// DYNAMIC_FOR frames instead: recording, comparing and replaying a picture
// that changes anyway cost twice the drawing. The same calls from the same
// reset state draw the same pixels; it then records again to see whether it
// has settled (a canvas that drew nothing stays shown, empty, until then).
// A layer shown only now and then (a cast's cut-in) names warm(ctx): what it
// will draw, drawn faintly once under the loading screen (ui-warm.js), or
// on its first frame when nothing loads.
//   const layers = new CanvasLayers({ className: "combat-overlay",
//     layers: [{ name: "bars", paint: (ctx) => ... }, ...] });  // bottom first
//   layers.frame(widthPx, heightPx, scale);  // every frame; paint() draws in units
//   layers.stats  // { painted, shown } this frame;  layers.dispose()
import { DrawRecorder } from "./draw-recorder.js";
import { defineUiWarm } from "./ui-warm.js";
import { profiler } from "../profiler/frame-profiler.js";

const DYNAMIC_AFTER = 3, DYNAMIC_FOR = 30;
const CLEAR = "UI 캔버스 › 지우기";
function clear(ctx) {
  profiler.enter(CLEAR);
  ctx.reset();
  profiler.exit();
}

export class CanvasLayers {
  constructor({ className, layers, parent = document.body }) {
    this.root = document.createElement("div");
    this.root.className = className;
    this.root.setAttribute("aria-hidden", "true");
    this.layers = layers.map(({ name, paint, warm = null }) => {
      const canvas = document.createElement("canvas");
      canvas.dataset.layer = name;
      canvas.hidden = true;
      this.root.append(canvas);
      const ctx = canvas.getContext("2d");
      // The profiler's row for this layer (its paint, compare and repaint).
      const section = `UI 캔버스 › ${className} 층 ${name}`;
      return { name, paint, canvas, ctx, recorder: new DrawRecorder(ctx), stale: true, changes: 0, direct: 0, section, warm, warned: false };
    });
    parent.append(this.root);
    this.width = 0;
    this.height = 0;
    this.stats = { painted: 0, shown: 0 };
    // A web font that finishes loading changes text drawn with the same commands.
    this.onFonts = () => { for (const layer of this.layers) layer.stale = true; };
    document.fonts?.addEventListener?.("loadingdone", this.onFonts);
    // The layers fill the screen: a warm frame is one at the window's size.
    this.dropWarm = this.layers.some(layer => layer.warm) ? defineUiWarm(() => {
      const scale = Math.min(devicePixelRatio, 2);
      this.frame(innerWidth * scale, innerHeight * scale, scale);
    }) : null;
  }
  // width/height: canvas pixels; scale: canvas pixels per drawing unit.
  frame(width, height, scale) {
    const resized = this.width !== width || this.height !== height;
    this.width = width;
    this.height = height;
    let painted = 0, shown = 0;
    for (const layer of this.layers) {
      profiler.enter(layer.section);
      const drawn = this.frameLayer(layer, resized, width, height, scale);
      profiler.exit();
      shown += drawn & 1;
      painted += drawn >> 1;
    }
    this.stats.painted = painted;
    this.stats.shown = shown;
  }
  // One layer's frame; returns shown (1) + painted (2).
  frameLayer(layer, resized, width, height, scale) {
    const { canvas, ctx, recorder } = layer;
    if (resized) {
      canvas.width = width;
      canvas.height = height;
      recorder.reset();
      layer.stale = true;
    }
    if (layer.warm) {
      // Shown for this one frame so the browser rasters it; the next frame repaints or hides it.
      canvas.hidden = false;
      clear(ctx);
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      layer.warm(ctx);
      layer.warm = null;
      layer.stale = true;
      return 3;
    }
    if (layer.direct > 0) {
      layer.direct--;
      // The next recorded frame compares against nothing: it repaints.
      layer.stale = true;
      if (canvas.hidden) canvas.hidden = false;
      clear(ctx);
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      layer.paint(ctx);
      return 3;
    }
    recorder.begin();
    recorder.setTransform(scale, 0, 0, scale, 0, 0);
    layer.paint(recorder);
    const changed = recorder.end() || layer.stale;
    // Development builds name a layer that fills or strokes paths: on a 4K
    // overlay that is a raster every changed frame (the interaction pill held
    // the 7900GRE at ~70 fps); UI pieces are painted once and stamped
    // (engine/ui/sprite-stamps.js).
    if (recorder.paths && changed && globalThis.__REEDLINE_DEV_API__ && !layer.warned) {
      layer.warned = true;
      console.warn(`UI 층 "${layer.name}"이 경로를 직접 그립니다(${recorder.paths}개): SpriteStamps로 미리 그려 찍으세요`);
    }
    layer.changes = changed && !layer.stale ? layer.changes + 1 : 0;
    if (layer.changes >= DYNAMIC_AFTER) { layer.changes = 0; layer.direct = DYNAMIC_FOR; }
    layer.stale = false;
    if (canvas.hidden !== !recorder.painted) canvas.hidden = !recorder.painted;
    if (!recorder.painted) return 0;
    if (!changed) return 1;
    clear(ctx);
    recorder.replay(ctx);
    return 3;
  }
  dispose() {
    document.fonts?.removeEventListener?.("loadingdone", this.onFonts);
    this.dropWarm?.();
    this.root.remove();
  }
}
