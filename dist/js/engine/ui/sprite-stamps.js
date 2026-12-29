import { markPainted } from "./draw-recorder.js";
import { fontsVersion } from "./fonts-version.js";

// UI pieces painted once onto a small canvas of their own and stamped onto a
// layer with one drawImage a frame (Unity UI draws sprites, not paths). A
// path filled on a full-screen 2D canvas every frame is rasterised again
// every frame: the interaction pill's rounded rectangles on the 4K overlay
// held the 7900GRE at ~70 fps whenever a pill showed, with the GPU copy engine
// at 20-40% (2026-11-29, five-way A/B in play: only hiding the shapes cured it).
//   const stamps = new SpriteStamps(16);
//   const s = stamps.peek(key, scale) ?? stamps.get(key, widthUnits, heightUnits, scale, paint, arg);
//   stamps.stamp(ctx, s, x, y);  // x, y: the piece's top left in units
// paint(ctx, arg) draws the piece at 0,0 in units. A piece repaints only when
// its key, the pixel scale or a loaded web font changes; `meta` keeps what
// its caller measured. Health bars keep their own state-keyed cache
// (ui/combat/bar-layers.js): their key is a row of numbers, not a name.
// The canvases are made with the cache (at load); the least recently stamped
// piece gives its canvas to a new key.
const PAD = 2; // units around the piece (antialiased edges)

export class SpriteStamps {
  constructor(limit = 16) {
    this.limit = limit;
    this.entries = new Map();
    this.free = [];
    this.clock = 0;
    // Made now, under the loading screen, not at the first pill of a raid.
    if (typeof OffscreenCanvas === "function")
      for (let i = 0; i < limit; i++) this.free.push(this.entry());
  }
  entry() {
    const canvas = new OffscreenCanvas(64, 32);
    return { canvas, ctx: canvas.getContext("2d"), pad: PAD, scale: 0, fonts: -1, width: 0, height: 0,
      sw: 0, sh: 0, w: 0, h: 0, used: 0, meta: {} };
  }
  // The piece for this key if it is painted for this scale and font state.
  peek(key, scale) {
    const entry = this.entries.get(key);
    if (!entry || entry.scale !== scale || entry.fonts !== fontsVersion()) return null;
    entry.used = ++this.clock;
    return entry;
  }
  get(key, width, height, scale, paint, arg) {
    const now = ++this.clock;
    let entry = this.entries.get(key);
    if (entry && entry.scale === scale && entry.fonts === fontsVersion() && entry.width === width && entry.height === height) {
      entry.used = now;
      return entry;
    }
    if (!entry) {
      entry = this.free.pop();
      if (!entry && this.entries.size < this.limit) entry = this.entry();
      if (!entry) {
        let oldKey = null, oldest = Infinity;
        for (const [k, e] of this.entries) if (e.used < oldest) { oldest = e.used; oldKey = k; }
        entry = this.entries.get(oldKey);
        this.entries.delete(oldKey);
      }
      this.entries.set(key, entry);
    }
    const { canvas, ctx } = entry;
    entry.scale = scale; entry.fonts = fontsVersion(); entry.width = width; entry.height = height; entry.used = now;
    // Whole canvas pixels, and the units they cover: stamped at the same scale it lands 1:1.
    entry.sw = Math.ceil((width + 2 * PAD) * scale); entry.sh = Math.ceil((height + 2 * PAD) * scale);
    entry.w = entry.sw / scale; entry.h = entry.sh / scale;
    // Grown only: a canvas resize reallocates its backing store.
    if (canvas.width < entry.sw || canvas.height < entry.sh) {
      canvas.width = Math.max(canvas.width, entry.sw);
      canvas.height = Math.max(canvas.height, entry.sh);
    }
    ctx.reset();
    ctx.setTransform(scale, 0, 0, scale, PAD * scale, PAD * scale);
    paint(ctx, arg);
    markPainted(canvas);
    return entry;
  }
  // Draws the piece with its top left at x, y (units), on whole pixels so it
  // lands 1:1 and sharp (a stamp at a fractional pixel is resampled, blurred).
  stamp(ctx, entry, x, y) {
    const scale = entry.scale;
    ctx.drawImage(entry.canvas, 0, 0, entry.sw, entry.sh,
      Math.round((x - PAD) * scale) / scale, Math.round((y - PAD) * scale) / scale, entry.w, entry.h);
  }
}
