import { packedArray } from "../lib/object-shape.js";

// Frame profiler (Unity Profiler + Frame Debugger style). Off, every hook is
// a single branch; on, each frame records:
//   cpu     self time per named section (frame loop pieces, simulation
//           boundaries, each view event type, the render steps watched by
//           RenderProbe), "기타" = the frame's untracked rest;
//   gpu     GPU ms per render pass (timer queries, filled a few frames late);
//   passes  draw calls, triangles and program switches per pass;
//   draws   per source (scene branch › named node · material): calls,
//           triangles, CPU submit ms, program switches (useProgram),
//           program re-selections (drawn as another shader variant than
//           the material's last draw, or after its needsUpdate: Three chose
//           its program again), GPU ms (with gpuPerDraw on: a timer query
//           per draw call, the passes' GPU then their draws' sum), vertices
//           handed to the vertex stage (indices x instances);
//   compiles / allocs  shader links and new GL buffers/textures with the
//           draw that caused them; objects: new Object3D count;
//   events  view event types this frame (first-in-raid ones in firsts);
//   gpuWait with syncGpu on: how long the GPU still worked after the frame's
//           commands (gl.finish; it stalls the pipeline, so off by default);
//   between the rest of the on-screen time (wall - cpuMs - gpuWait), split
//           in waits: the browser's update after the frame's work (style,
//           layout, paint, commit: until a message posted at the frame's end
//           runs) and the rest (other tasks, compositing, GPU, present, vsync);
//   heap    JS heap (Chrome performance.memory; exact only with
//           --enable-precise-memory-info, else heapPrecise false): alloc KB
//           the frame grew it by, gcIn/gcAfter KB a collection freed inside
//           the frame or after it (in its "between" time);
//   alloc   with heapSections on (exact heap only): KB each section
//           allocated itself (children excluded), what makes the garbage;
//   longFrame the browser's own split of a frame over 50 ms (Long Animation
//           Frames: script, rAF callbacks, style and layout).
// sections(rows) names other systems' methods ([label, owner, key]: a
// prototype or object and its method) as CPU sections: wrapped only while
// profiling, the originals put back when it stops, so off they cost nothing.
// counter(label, read) adds a running total someone keeps (work done, e.g.
// navigation ground sampled); a frame records how much it grew (counts).
// The last `capacity` frames stay in a ring; toJSON() exports them. One
// shared instance (`profiler`, like simClock): systems report into it
// without being handed it; attach(render) names the renderer to probe.
// Light mode (setLight, the hitch recorder's, always on in the game): the
// same frames without the render probe or the wrapped sections, sections
// timed only LIGHT_DEPTH deep (deeper ones count to their parent), view
// events counted, not timed (countEvents), detail sections skipped
// (enterDetail), one heap reading a frame, the last
// lightCapacity frames kept; frameStats() adds the renderer's totals (gl).
// onFrame(listener) hears each frame once its wall time is known, and null
// when a raid loads.
const SECTION_DEPTH = 32, LIGHT_DEPTH = 3;
export const LISTENERS_SECTION = "프레임: 끊김 기록";
// The parts of a frame's "between" time (frame.waits).
export const WAIT_UPDATE = "브라우저 갱신 (스타일·레이아웃·페인트·커밋)",
  WAIT_NEXT = "그 밖 대기 (다른 작업·합성·GPU·표시)";

const keyed = () => Object.create(null);
export class FrameProfiler {
  constructor({ capacity = 900 } = {}) {
    this.render = null;
    this.capacity = capacity;
    this.enabled = false;
    this.light = false;
    this.lightCapacity = 240;
    this.skipped = 0;
    this.tracked = 0;
    this.eventSlots = new Map();
    this.touched = [];
    this.lastSerial = null;
    this.frameStats = null;
    this.frameListeners = new Set();
    this.frames = [];
    this.index = 0;
    this.current = null;
    this.seenEvents = new Set();
    this.listeners = new Set();
    this.stack = packedArray(SECTION_DEPTH, "");
    this.starts = new Float64Array(SECTION_DEPTH);
    this.children = new Float64Array(SECTION_DEPTH);
    this.depth = 0;
    this.probe = null;
    this.objectSerial = null;
    this.syncGpu = false;
    this.gpuPerDraw = false;
    this.longFrames = null;
    this.sectionRows = [];
    this.sectionRestores = [];
    this.spanDepth = -1;
    this.spanNested = 0;
    this.counters = [];
    this.lastHeap = null;
    this.started = 0;
    this.heapSections = false;
    this.heapStarts = new Float64Array(SECTION_DEPTH);
    this.heapChildren = new Float64Array(SECTION_DEPTH);
    this.spanHeap = 0;
    this.spanHeapNested = 0;
    // The browser's update ends where a message posted at a frame's end runs.
    this.painting = null;
    this.channel = null;
  }
  heapNow() { return this.heapSections ? globalThis.performance?.memory?.usedJSHeapSize ?? 0 : 0; }
  // Allocation of a closing section: a collection inside it reads negative
  // and counts nothing.
  addAlloc(label, bytes) {
    if (!(bytes > 0)) return;
    const alloc = this.current.alloc ||= {};
    alloc[label] = (alloc[label] || 0) + bytes / 1024;
  }
  counter(label, read) { this.counters.push({ label, read, at: 0 }); }
  sections(rows) {
    this.sectionRows.push(...rows);
    if (this.enabled) this.wrapSections(rows);
  }
  wrapSections(rows) {
    for (const [label, owner, key] of rows) this.sectionRestores.push(this.watch(label, owner, key));
  }
  // createProbe builds the renderer-side probe; the timing core itself stays
  // free of the renderer so rules and headless code can import it.
  attach(render, createProbe) {
    this.createProbe = createProbe;
    if (this.render === render) return;
    const was = this.enabled;
    this.setEnabled(false);
    this.render = render;
    this.setEnabled(was);
  }
  setEnabled(enabled) {
    enabled = Boolean(enabled) && Boolean(this.render) && Boolean(this.createProbe);
    if (enabled === this.enabled) return;
    this.enabled = enabled;
    this.current = null;
    this.depth = 0;
    if (enabled) {
      this.probe = this.createProbe(this.render, this);
      this.objectSerial = this.probe.objectSerial;
      this.wrapSections(this.sectionRows);
      this.observeLongFrames();
    } else {
      this.probe?.dispose();
      this.probe = null;
      for (const restore of this.sectionRestores.splice(0).reverse()) restore();
      if (!this.light) this.stopLongFrames();
    }
    for (const listener of this.listeners) listener(this);
  }
  setLight(light) {
    this.light = Boolean(light);
    if (this.enabled) return;
    if (this.light) this.observeLongFrames();
    else { this.current = null; this.depth = 0; this.stopLongFrames(); }
  }
  stopLongFrames() { this.longFrames?.disconnect(); this.longFrames = null; }
  onFrame(listener) { this.frameListeners.add(listener); return () => this.frameListeners.delete(listener); }
  // Loading (a new raid): event types count as first-time again, and the
  // last frame before it does not take the loading time as its own.
  resetRaid() {
    this.seenEvents.clear();
    if (this.current) this.endFrame();
    const last = this.frames.at(-1);
    if (last && last.wall === null) { last.wall = last.cpuMs; last.between = 0; last.cut = true; }
    for (const listener of this.frameListeners) listener(null);
  }
  clear() { this.frames.length = 0; this.current = null; }

  // wall: from this frame's work starting to the next one's (what the frame
  // cost on screen); the newest frame has none yet. Not between the
  // browser's frame times (now): it issues the next frame while this one
  // still works, so a long frame showed up as the wait of the one after it.
  beginFrame(now) {
    if (!this.enabled && !this.light) return;
    if (this.current) this.endFrame();
    const last = this.frames.at(-1), start = performance.now();
    if (last && last.wall === null) {
      last.wall = start - this.started;
      last.between = Math.max(0, last.wall - last.cpuMs - (last.gpuWait || 0));
      if (last.painted !== undefined) {
        const update = Math.min(last.between, Math.max(0, last.painted - last.ended));
        last.waits = { [WAIT_UPDATE]: update, [WAIT_NEXT]: last.between - update };
      }
      delete last.painted; delete last.ended;
    }
    // Records keyed by section, pass or type are dictionaries (no hidden
    // class): as plain objects every frame grew its own chain of hidden
    // classes in its own key order, and a time first stored as a whole number
    // and then as a fraction retired them, most of a fight's V8 map churn
    // with the hitch record always on.
    this.current = { i: this.index++, t: now, wall: null, cpu: keyed(), gpu: keyed(), passes: keyed(), draws: keyed(),
      compiles: [], allocs: keyed(), events: keyed(), firsts: [], objects: 0, cpuMs: 0, start,
      object: this.lastSerial ?? this.objectSerial?.() ?? 0, counts: keyed() };
    this.started = start;
    this.tracked = 0;
    this.touched.length = 0;
    for (const c of this.counters) c.at = c.read();
    const heap = globalThis.performance?.memory?.usedJSHeapSize;
    // Light: one heap reading a frame (it costs ~25 us): the net change over
    // the frame and the time after it (alloc, or gc when it shrank).
    if (heap !== undefined && !this.enabled) {
      const last = this.frames.at(-1);
      if (last && this.lastHeap !== null) {
        const grew = (heap - this.lastHeap) / 1024;
        last.heap = grew >= 0 ? { alloc: grew } : { gc: -grew };
      }
      this.lastHeap = heap;
    } else if (heap !== undefined) {
      this.current.heapAt = heap;
      // Freed between frames: the previous frame's "between" time held it.
      const last = this.frames.at(-1);
      if (last && this.lastHeap !== null && heap < this.lastHeap) (last.heap ||= {}).gcAfter = (this.lastHeap - heap) / 1024;
    }
    this.depth = 0;
    this.skipped = 0;
    // The closed frame's listeners: their own time is a section of this one.
    if (last && last.wall !== null && !last.cut && this.frameListeners.size) {
      this.enter(LISTENERS_SECTION);
      for (const listener of this.frameListeners) listener(last);
      this.exit();
    }
  }
  endFrame() {
    const frame = this.current;
    if (!frame) return;
    this.skipped = 0;
    while (this.depth) this.exit();
    frame.cpuMs = performance.now() - frame.start;
    if (this.syncGpu && this.probe) {
      const start = performance.now();
      this.probe.gl.finish();
      frame.gpuWait = performance.now() - start;
    }
    for (const slot of this.touched) frame.events[slot.type] = (frame.events[slot.type] || 0) + slot.n;
    this.touched.length = 0;
    const tracked = this.tracked;
    if (frame.cpuMs > tracked) frame.cpu["기타 (추적 안 된 일)"] = frame.cpuMs - tracked;
    if (frame.heapAt !== undefined) {
      const end = globalThis.performance.memory.usedJSHeapSize, heap = frame.heap ||= {};
      if (end >= frame.heapAt) heap.alloc = (end - frame.heapAt) / 1024;
      else heap.gcIn = (frame.heapAt - end) / 1024;
      this.lastHeap = end;
      delete frame.heapAt;
    }
    for (const c of this.counters) { const grew = c.read() - c.at; if (grew) frame.counts[c.label] = grew; }
    // Objects made after this frame's work count to the next frame.
    this.lastSerial = this.objectSerial?.() ?? null;
    frame.objects = Math.max(0, (this.lastSerial ?? 0) - frame.object);
    delete frame.object; delete frame.start;
    this.probe?.endFrame(frame);
    if (this.frameStats) frame.gl = this.frameStats();
    if (this.enabled) this.awaitPaint(frame);
    this.frames.push(frame);
    const keep = this.enabled ? this.capacity : this.lightCapacity;
    while (this.frames.length > keep) this.frames.shift();
    this.current = null;
  }
  // The browser's own update after this frame's work (style, layout, paint,
  // commit) runs in the same task: a message posted now runs once it is done.
  awaitPaint(frame) {
    if (typeof MessageChannel !== "function") return;
    if (!this.channel) {
      this.channel = new MessageChannel();
      this.channel.port1.onmessage = () => {
        if (this.painting) this.painting.painted = performance.now();
        this.painting = null;
      };
    }
    frame.ended = performance.now();
    this.painting = frame;
    this.channel.port2.postMessage(0);
  }
  // Long Animation Frames (Chrome): the browser's split of a long frame,
  // laid on the profiled frames it overlaps.
  observeLongFrames() {
    if (this.longFrames || !globalThis.PerformanceObserver?.supportedEntryTypes?.includes("long-animation-frame")) return;
    this.longFrames = new globalThis.PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const end = entry.startTime + entry.duration;
        const frame = this.frames.findLast(f => f.t <= end && f.t + (f.wall ?? 0) >= entry.startTime);
        if (!frame) continue;
        let script = 0;
        for (const s of entry.scripts || []) script += s.duration;
        frame.longFrame = { ms: entry.duration, blocking: entry.blockingDuration, script,
          animationFrames: entry.styleAndLayoutStart - entry.renderStart,
          styleLayout: end - entry.styleAndLayoutStart };
      }
    });
    this.longFrames.observe({ type: "long-animation-frame", buffered: false });
  }
  // Nested sections: a section's time is its own, children excluded.
  enter(label) {
    if (!this.current) return;
    if (this.depth >= (this.enabled ? SECTION_DEPTH : LIGHT_DEPTH)) { this.skipped++; return; }
    const d = this.depth++;
    this.stack[d] = label;
    this.starts[d] = performance.now();
    this.children[d] = 0;
    if (this.heapSections) { this.heapStarts[d] = this.heapNow(); this.heapChildren[d] = 0; }
  }
  // Detail sections: timed by the full profiler only. In light mode (the
  // hitch record, always on) and off each call is one branch, so the parts
  // of one view event (an actor pose's skin, clip, IK...) cost nothing per
  // actor there. setEnabled drops the open frame, so a pair cannot straddle
  // a switch.
  enterDetail(label) { if (this.enabled) this.enter(label); }
  exitDetail() { if (this.enabled) this.exit(); }
  // One detail section after another: the open one closes and the next opens
  // on one clock reading (a run of n sections takes n + 1 readings, not 2n).
  // Time between them counts to the next. lapDetail(next) after enterDetail;
  // exitDetail closes the last.
  lapDetail(label) { if (this.enabled) this.lap(label); }
  lap(label) {
    if (this.skipped || !this.current || !this.depth) return; // a skipped (too deep) section stays skipped
    const d = this.depth - 1, now = performance.now(), elapsed = now - this.starts[d];
    this.add(this.stack[d], elapsed - this.children[d]);
    if (d) this.children[d - 1] += elapsed;
    if (d === this.spanDepth) this.spanNested += elapsed;
    if (this.heapSections) {
      const heap = this.heapNow(), grew = Math.max(0, heap - this.heapStarts[d]);
      this.addAlloc(this.stack[d], grew - this.heapChildren[d]);
      if (d) this.heapChildren[d - 1] += grew;
      if (d === this.spanDepth) this.spanHeapNested += grew;
      this.heapStarts[d] = heap; this.heapChildren[d] = 0;
    }
    this.stack[d] = label; this.starts[d] = now; this.children[d] = 0;
  }
  exit() {
    if (this.skipped) { this.skipped--; return; }
    if (!this.current || !this.depth) return;
    const d = --this.depth, elapsed = performance.now() - this.starts[d];
    this.add(this.stack[d], elapsed - this.children[d]);
    if (d) this.children[d - 1] += elapsed;
    if (d === this.spanDepth) this.spanNested += elapsed;
    if (this.heapSections) {
      const grew = Math.max(0, this.heapNow() - this.heapStarts[d]);
      this.addAlloc(this.stack[d], grew - this.heapChildren[d]);
      if (d) this.heapChildren[d - 1] += grew;
      if (d === this.spanDepth) this.spanHeapNested += grew;
    }
  }
  // A span timed from outside (a rule region between two boundaries) that
  // sections may open inside: beginSpan() at its start, then addSpan gives
  // the span only the time its own sections did not take.
  beginSpan() {
    this.spanDepth = this.depth;
    this.spanNested = 0;
    if (this.heapSections) { this.spanHeap = this.heapNow(); this.spanHeapNested = 0; }
  }
  addSpan(label, ms) {
    const own = ms - (this.spanDepth === this.depth ? this.spanNested : 0);
    this.add(label, own);
    if (this.heapSections && this.current) {
      const grew = Math.max(0, this.heapNow() - this.spanHeap);
      this.addAlloc(label, grew - (this.spanDepth === this.depth ? this.spanHeapNested : 0));
      if (this.depth) this.heapChildren[this.depth - 1] += grew;
    }
    this.addChildTime(own);
    this.spanDepth = -1;
  }
  // Light mode's view events: count of a type delivered in a run, gathered
  // per type in a reused slot and written to frame.events when the frame
  // ends (firsts on the first of a raid). No clock: their time stays in the
  // rule region they were delivered in.
  countEvents(type, count) {
    const frame = this.current;
    if (!frame) return;
    let slot = this.eventSlots.get(type);
    if (!slot) this.eventSlots.set(type, slot = { type, n: 0, frame: -1 });
    if (slot.frame !== frame.i) {
      slot.frame = frame.i; slot.n = 0;
      this.touched.push(slot);
      if (!this.seenEvents.has(type)) { this.seenEvents.add(type); frame.firsts.push(type); }
    }
    slot.n += count;
  }
  // Time already measured elsewhere (a boundary-to-boundary span), counted
  // as the enclosing section's child.
  add(label, ms) {
    const cpu = this.current?.cpu;
    if (!cpu || !(ms > 0)) return;
    cpu[label] = (cpu[label] || 0) + ms;
    this.tracked += ms;
  }
  addChildTime(ms) { if (this.depth) this.children[this.depth - 1] += ms; }
  // Wrap owner[key] as a section while profiling; returns the restore.
  watch(label, owner, key) {
    const original = owner?.[key];
    if (typeof original !== "function") return () => {};
    const profiler = this, own = Object.hasOwn(owner, key);
    owner[key] = function (...args) {
      profiler.enter(label);
      try { return original.apply(this, args); } finally { profiler.exit(); }
    };
    return () => { if (own) owner[key] = original; else delete owner[key]; };
  }
  // A gameplay event (view event type; count of them) for the marker lane.
  mark(type, count = 1) {
    const frame = this.current;
    if (!frame) return;
    frame.events[type] = (frame.events[type] || 0) + count;
    if (!this.seenEvents.has(type)) { this.seenEvents.add(type); frame.firsts.push(type); }
  }
  frameAt(i) { return this.frames.find(frame => frame.i === i) || null; }
  worst(count = 1) { return this.frames.filter(f => f.wall !== null).sort((a, b) => b.wall - a.wall).slice(0, count); }
  toJSON() {
    const gpu = this.probe?.gpuStatus ?? "off";
    const canvas = this.render.renderer.domElement;
    return { version: 1, at: new Date().toISOString(), buffer: [canvas.width, canvas.height],
      gpuName: this.probe?.gpuName ?? null, gpuTimer: gpu, heapPrecise: this.heapPrecise(), frames: this.frames };
  }
  // Without the precise flag Chrome rounds the heap size to coarse steps.
  heapPrecise() {
    const frames = this.frames.slice(-120), sizes = frames.map(f => f.heap?.alloc).filter(v => v > 0);
    return sizes.some(v => v % 1 !== 0 || v < 100);
  }
}

export const profiler = new FrameProfiler();
