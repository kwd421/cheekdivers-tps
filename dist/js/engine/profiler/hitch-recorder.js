import { profiler as sharedProfiler, WAIT_UPDATE, WAIT_NEXT } from "./frame-profiler.js";
import { saveJSON } from "./save-json.js";
import { creationSeal } from "../render/creation-seal.js";
import { gpuOverlap, installLightGpuTimer } from "./light-gpu-timer.js";

// Hitch record (always on in the game, the shipped build too): the frame
// profiler runs in its light mode (top-level sections, no render probe) and
// keeps ~2 s of frames. A live frame (the game says which: a raid running,
// not paused) slower than HITCH_RULE is stored with the BEFORE frames ahead
// of it: section times, events (firsts: first time this raid), the browser's
// time between frames, the GPU time of each pass and its draws (light-gpu-timer.js), the camera, JS
// heap, new Object3Ds, draw calls and the GL objects
// and shader programs made (gl), with the machine and the settings. A hitch
// within BEFORE frames of the last joins its record. The raid's record goes
// to local storage only off the raid's frames: when the page hides or closes
// and when the next raid loads, so the last raid's survives a reload. A write
// mid-raid (idle time, every 15 s) took up to 22 ms on the 7900GRE record and
// was itself a hitch. Each write's time is in the file (storageWrites).
// save() (F7, the pause menu) hands it over as a file.
// Sustained drops too (the 7900GRE at 144 Hz fell to 72-100 fps for a second
// or more, each frame under 2x the median): the median of the last SHORT
// frames over dropOverBaseline times the median of the last BASELINE frames
// stores a drop record (drop: true), at most one per SHORT frames.
export const HITCH_RULE = { overMs: 25, overMedian: 2, medianFloorMs: 12, dropOverBaseline: 1.3 };
const BEFORE = 30, MAX_FRAMES = 150, MAX_RECORDS = 16, MEDIAN_WINDOW = 120, MEDIAN_EVERY = 30,
  SHORT = 30, BASELINE = 600, DROP_EVERY = 10;
export const HITCH_STORAGE_KEY = "reedline.hitches";
const round = (v) => Math.round(v * 100) / 100;
const rounded = (values) => {
  const out = {};
  for (const key in values) if (values[key] >= 0.005) out[key] = round(values[key]);
  return out;
};

export class HitchRecorder {
  constructor(profiler = sharedProfiler) {
    this.profiler = profiler;
    this.records = [];
    this.open = null;
    this.raid = null;
    this.walls = new Float64Array(MEDIAN_WINDOW);
    this.sorted = new Float64Array(MEDIAN_WINDOW);
    this.long = new Float64Array(BASELINE);
    this.longSorted = new Float64Array(BASELINE);
    this.baseline = 0;
    this.lastDrop = -Infinity;
    this.walled = 0;
    this.median = 0;
    this.hiddenUntil = 0;
    this.writes = [];
    this.stored = null;
  }
  // live(): this frame counts (a raid running, not paused); context(): what
  // the game adds to a record (map, settings, enemies).
  attach(render, { live, context, storage }) {
    this.render = render;
    this.live = live;
    this.context = context;
    this.storage = storage;
    try { this.stored = storage?.getItem(HITCH_STORAGE_KEY) || null; } catch { this.stored = null; }
    try { this.storedCount = this.stored ? JSON.parse(this.stored).hitches.length : 0; } catch { this.stored = null; this.storedCount = 0; }
    const profiler = this.profiler, info = render.renderer.info;
    // Object3Ds made so far (the creation seal counts three's hook; making one
    // here to read its id would itself be a creation every frame).
    profiler.objectSerial ??= () => creationSeal.created.Object3D;
    let programs = 0, geometries = 0, textures = 0;
    const gpuResults = installLightGpuTimer(render, profiler);
    profiler.frameStats = () => {
      gpuResults();
      const p = info.programs?.length ?? 0, { geometries: g, textures: t } = info.memory;
      // The camera too: what the frame looked at (position, zoom) when a pass's GPU time moves.
      const cam = render.camera, at = cam?.position;
      const stats = { calls: info.render.calls, triangles: info.render.triangles,
        newPrograms: Math.max(0, p - programs), newGeometries: Math.max(0, g - geometries), newTextures: Math.max(0, t - textures),
        camera: at ? [round(at.x), round(at.y), round(at.z), round(cam.zoom ?? 1)] : null };
      programs = p; geometries = g; textures = t;
      return stats;
    };
    profiler.onFrame((frame) => frame ? this.closed(frame) : this.raidLoaded());
    profiler.setLight(true);
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) this.persist();
      else this.hiddenUntil = performance.now();
    });
    window.addEventListener("keydown", (event) => {
      if (event.code !== "F7" || event.repeat || event.ctrlKey || event.altKey || event.metaKey) return;
      event.preventDefault();
      this.save();
    });
    window.addEventListener("pagehide", () => this.persist());
    return this;
  }
  // Hitches this raid, or else the last raid's (stored).
  get count() { return this.records.length || this.storedCount || 0; }
  raidLoaded() {
    if (this.records.length) this.persist();
    this.records = [];
    this.open = null;
    this.raid = null;
    this.writes = [];
    this.walled = 0;
    this.median = 0;
    this.baseline = 0;
    this.lastDrop = -Infinity;
  }
  closed(frame) {
    // A frame that ran up to a hidden tab measured the time away.
    if (!this.live?.() || frame.t < this.hiddenUntil) return;
    if (!this.raid) this.raid = { started: new Date().toISOString(), t0: frame.t, frames: 0, dropped: 0 };
    this.raid.frames++;
    const wall = frame.wall, median = this.median;
    if (wall > HITCH_RULE.overMs || (median > 0 && wall > HITCH_RULE.overMedian * median && wall > HITCH_RULE.medianFloorMs))
      this.capture(frame);
    else if (this.walled % DROP_EVERY === 0 && this.dropping(frame)) this.capture(frame, true);
    this.long[this.walled % BASELINE] = wall;
    this.walls[this.walled++ % MEDIAN_WINDOW] = wall;
    if (this.walled % MEDIAN_EVERY === 0 && this.walled >= MEDIAN_WINDOW / 2) {
      const n = Math.min(this.walled, MEDIAN_WINDOW), sorted = this.sorted.subarray(0, n);
      sorted.set(this.walls.subarray(0, n));
      sorted.sort();
      this.median = sorted[n >> 1];
    }
    if (this.walled % BASELINE === 0) {
      this.longSorted.set(this.long);
      this.longSorted.sort();
      this.baseline = this.longSorted[BASELINE >> 1];
    }
  }
  // The last SHORT frames' median well over the baseline's (once per SHORT).
  dropping(frame) {
    if (!this.baseline || frame.i - this.lastDrop < SHORT || this.walled < SHORT) return false;
    const end = this.walled % BASELINE, short = this.sorted.subarray(0, SHORT);
    for (let k = 0; k < SHORT; k++) short[k] = this.long[(end - 1 - k + BASELINE) % BASELINE];
    short.sort();
    if (short[SHORT >> 1] <= HITCH_RULE.dropOverBaseline * this.baseline) return false;
    this.lastDrop = frame.i;
    return true;
  }
  capture(frame, drop = false) {
    const frames = this.profiler.frames, open = this.open;
    if (!drop && open && !open.drop && this.records.includes(open) && frame.i - open.frames.at(-1).i <= BEFORE && open.frames.length < MAX_FRAMES) {
      for (const f of frames) if (f.i > open.frames.at(-1).i && f.i <= frame.i) open.frames.push(f);
      open.hitches.push(frame.i);
      open.wall = Math.max(open.wall, frame.wall);
    } else {
      const record = { t: frame.t, wall: frame.wall, median: this.median, hitches: [frame.i], drop,
        baseline: this.baseline,
        context: this.context?.() ?? null, buffer: [this.render.renderer.domElement.width, this.render.renderer.domElement.height],
        frames: frames.filter(f => f.i <= frame.i && f.i >= frame.i - BEFORE) };
      if (this.records.length >= MAX_RECORDS) {
        // Full: the mildest record gives way to a worse one.
        // Drops and hitches each keep half the room.
        const same = this.records.filter(r => r.drop === drop),
          pool = same.length >= MAX_RECORDS / 2 ? same : this.records.filter(r => r.drop !== drop);
        const mildest = pool.reduce((a, b) => b.wall < a.wall ? b : a);
        this.raid.dropped++;
        if (pool === same && mildest.wall >= record.wall) return;
        this.records.splice(this.records.indexOf(mildest), 1);
      }
      this.records.push(this.open = record);
    }
  }
  persist() {
    if (!this.records.length || !this.storage) return;
    const start = performance.now();
    try { this.write(); } finally {
      if (this.raid && this.writes.length < 50) this.writes.push({ rafAtMs: round(start - this.raid.t0), ms: round(performance.now() - start) });
    }
  }
  write() {
    const report = this.report();
    for (let keep = report.hitches.length; keep > 0; keep >>= 1) {
      try {
        report.hitches = report.hitches.slice(-keep);
        this.stored = JSON.stringify(report);
        this.storage.setItem(HITCH_STORAGE_KEY, this.stored);
        this.storedCount = report.hitches.length;
        return;
      } catch { /* Full storage: fewer records. */ }
    }
  }
  save() {
    if (this.records.length) saveJSON("reedline-hitches", this.report());
    else if (this.stored) saveJSON("reedline-hitches", this.stored);
    else return false;
    return true;
  }
  report() {
    const { raid } = this, canvas = this.render.renderer.domElement, t0 = raid?.t0 ?? 0;
    return { kind: "reedline-hitches", version: 1, about: "끊김 프레임(hitchFrames)과 그 앞 30프레임. drop: 최근 30프레임 중앙값이 기준(최근 600프레임 중앙값, baseline)의 1.3배를 넘은 지속 하락. 시간은 ms, 힙은 KB. gpu: 패스별 GPU 시간(그림자·렌더 타깃·화면), passes: 패스별 [드로우콜, 삼각형], gl.camera: 카메라 [x, y, z, zoom]. gpuTiming.reliable이 false면(애플 M 계열 등 타일 GPU) 패스별 GPU 시간을 신뢰할 수 없음. skippedOverlap은 반복해서 겹치는 GPU 시간 측정을 중단하고 패스별 드로·삼각형만 센 프레임 수. 가벼운 기록(lightSections): 뷰 사건은 수만 세고 시간은 그 사건이 나온 규칙 구역에 들어감. 종류별 시간은 F9 프로파일러.", raidStarted: raid?.started ?? null, saved: new Date().toISOString(),
      rule: HITCH_RULE, liveFrames: raid?.frames ?? 0, medianWall: round(this.median), droppedRecords: raid?.dropped ?? 0,
      machine: this.machine(canvas), gpuTiming: this.gpuTiming(), lightSections: !this.profiler.enabled, storageWrites: this.writes,
      hitches: this.records.map(r => this.recordOut(r, t0)) };
  }
  // Event types in every frame of a record (steady) are listed once; the
  // frames before a hitch keep their other events and sections of 0.05 ms
  // and more, the hitch frames everything.
  recordOut(r, t0) {
    const steady = Object.keys(r.frames[0].events).filter(type => r.frames.every(f => f.events[type]));
    return { rafAtMs: round(r.t - t0), wall: round(r.wall), median: round(r.median), hitchFrames: r.hitches,
      ...(r.drop ? { drop: true, baseline: round(r.baseline) } : {}),
      buffer: r.buffer, context: r.context, steadyEvents: steady,
      frames: r.frames.map(f => this.slim(f, t0, r.hitches.includes(f.i) ? null : steady)) };
  }
  // Per-pass GPU timer queries only add up on an immediate-mode GPU. On a
  // tiled one (Apple M-series under ANGLE Metal) the pass segments overlap:
  // an M5 record summed 73-275 ms of GPU in 16.7 ms frames. Frames whose GPU
  // rows add up to over 1.5 times their wall time mark the record's GPU
  // times unreliable, so nobody reads them as costs.
  gpuTiming() {
    let frames = 0, over = 0, skippedOverlap = 0;
    for (const record of this.records) for (const frame of record.frames) {
      if (frame.gpuOverlap) skippedOverlap++;
      const overlap = gpuOverlap(frame);
      if (overlap === undefined) continue;
      frames++;
      if (overlap) over++;
    }
    return { framesWithGpu: frames, overWall: over, skippedOverlap, reliable: frames > 0 && !skippedOverlap && over / frames < 0.1 };
  }
  machine(canvas) {
    if (!this.gpu) {
      const gl = this.render.renderer.getContext(), ext = gl.getExtension("WEBGL_debug_renderer_info");
      this.gpu = ext ? [gl.getParameter(ext.UNMASKED_RENDERER_WEBGL), gl.getParameter(ext.UNMASKED_VENDOR_WEBGL)]
        : [gl.getParameter(gl.RENDERER), gl.getParameter(gl.VENDOR)];
    }
    const nav = globalThis.navigator || {};
    return { gpu: this.gpu[0], gpuVendor: this.gpu[1], screen: [screen.width, screen.height], devicePixelRatio,
      window: [innerWidth, innerHeight], buffer: [canvas.width, canvas.height], cores: nav.hardwareConcurrency ?? null,
      memoryGB: nav.deviceMemory ?? null, userAgent: nav.userAgent ?? "" };
  }
  // One frame in the file (rafAtMs: its rAF time from the raid's first
  // live frame): ms rounded, empty parts left out, sections
  // slowest first; steady: a frame before the hitch (see recordOut).
  slim(f, t0, steady) {
    const out = { i: f.i, rafAtMs: round(f.t - t0), wall: round(f.wall ?? 0), cpu: round(f.cpuMs), between: round(f.between ?? 0) };
    if (f.waits) out.waits = { browserUpdate: round(f.waits[WAIT_UPDATE]), other: round(f.waits[WAIT_NEXT]) };
    const sections = Object.entries(f.cpu).filter(([, ms]) => !steady || ms >= 0.05).sort((a, b) => b[1] - a[1]);
    out.sections = rounded(Object.fromEntries(sections));
    const events = steady ? Object.fromEntries(Object.entries(f.events).filter(([type]) => !steady.includes(type))) : f.events;
    if (Object.keys(events).length) out.events = events;
    if (f.firsts.length) out.firsts = f.firsts;
    if (f.gl) out.gl = f.gl;
    if (f.objects) out.newObjects = f.objects;
    if (f.compiles.length) out.compiles = f.compiles;
    if (Object.keys(f.gpu).length) out.gpu = rounded(f.gpu);
    // Draw calls and triangles per pass (the light GPU timer's segments).
    const passes = Object.entries(f.passes || {}).filter(([, row]) => row.calls);
    if (passes.length) out.passes = Object.fromEntries(passes.map(([name, row]) => [name, [row.calls, row.triangles]]));
    if (f.heap) out.heapKB = rounded(f.heap);
    if (f.longFrame) out.longFrame = rounded(f.longFrame);
    if (Object.keys(f.counts || {}).length) out.counts = f.counts;
    return out;
  }
}

export const hitches = new HitchRecorder();
