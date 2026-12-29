import * as THREE from "three";
import { creationSeal } from "../render/creation-seal.js";

// The profiler's renderer side, installed only while profiling and removed
// whole on dispose. It wraps the RenderSystem's steps (RENDER_SECTIONS:
// CPU self time), three's draw entry (renderBufferDirect: which source
// draws, in which pass, at what CPU cost), the pass changes (shadow map,
// render targets: one GPU timer query per pass segment) and the GL calls
// that compile or allocate mid-frame (attributed to the draw in progress).
// With profiler.gpuPerDraw on, each GL draw call gets its own timer query
// instead (a source's GPU time, row 5 of frame.draws); a pass's GPU is then
// the sum of its draws (clears and multisample resolves left out).

// RenderSystem steps timed as CPU sections: [label, path to owner, method].
const RENDER_SECTIONS = [
  ["렌더: 그 밖", [], "render"],
  ["렌더: 카메라", [], "updateCamera"],
  ["렌더: 행렬 갱신", [], "updateSceneWorldMatrices"],
  ["렌더: 표현 패스 준비", [], "preparePresentationPasses"],
  ["렌더: 라이브 인스턴스", ["liveInstances"], "begin"],
  ["렌더: 행위자 무리 (행렬·부품)", ["crowd"], "update"],
  ["렌더: 라이브 인스턴스 배치 새로 잡기", ["liveInstances"], "reserve"],
  ["렌더: 라이브 인스턴스 그리기 묶음", ["liveInstances"], "pack"],
  ["렌더: 공간 인스턴스", ["spatialInstances"], "begin"],
  ["렌더: 바닥 투영 준비", ["groundProjection"], "prepare"],
  // Its two draws: the receivers' camera depth under the marks, and the
  // marks' artwork from the projector (their draws: the passes' rows).
  ["렌더: 바닥 투영 › 받는 면 깊이", ["groundProjection"], "captureDepth"],
  ["렌더: 바닥 투영 › 자국 그림", ["groundProjection"], "drawArtwork"],
  ["렌더: 월드 고정 UI 배치", ["worldUI"], "update"],
  // Self time: the shadow pass's own scene walk (its draws are below).
  ["렌더: 그림자 맵", ["renderer", "shadowMap"], "render"],
  // Self time: what three does once per render call outside the steps
  // below (render states, lights set up, clears, the list's begin and end).
  ["렌더: three 제출", ["renderer"], "render"],
];
// Inside three's render(): its scene walk (render list init to finish:
// visibility, frustum culls, per-object geometry and instance buffer
// checks), the list sort, each draw's state, program and uniforms
// (renderBufferDirect), the GL draw calls, and buffer and texture uploads
// (frame.uploads: by attribute name and draw source, textures by source).
// THREE_GAP: three's work per drawn object between one draw and the next
// (onBeforeRender callbacks, model-view and normal matrices).
const THREE_WALK = "렌더: three 제출 › 장면 훑기", THREE_SORT = "렌더: three 제출 › 정렬",
  THREE_GAP = "렌더: three 제출 › 물체마다 준비 (onBeforeRender·행렬)",
  THREE_DRAW = "렌더: three 제출 › 그리기 상태·유니폼", THREE_CALL = "렌더: three 제출 › GL 그리기 호출",
  BUFFER_UPLOAD = "렌더: three 제출 › 버퍼 업로드", TEXTURE_UPLOAD = "렌더: three 제출 › 텍스처 업로드";
const GL_DRAWS = ["drawElements", "drawArrays", "drawElementsInstanced", "drawArraysInstanced"];
const MULTI_DRAWS = ["multiDrawElementsWEBGL", "multiDrawArraysWEBGL"];
// Vertices a GL draw call hands the vertex stage (before the post-transform
// cache): its index (or vertex) count, times its instances.
function drawnVertices(call, args) {
  if (call === "drawElements") return args[1];
  if (call === "drawArrays") return args[2];
  if (call === "drawElementsInstanced") return args[1] * args[4];
  if (call === "drawArraysInstanced") return args[2] * args[3];
  // multiDrawElementsWEBGL(mode, counts, countsOffset, type, offsets, offsetsOffset, drawCount);
  // multiDrawArraysWEBGL(mode, firsts, firstsOffset, counts, countsOffset, drawCount).
  const [counts, from, n] = call === "multiDrawElementsWEBGL" ? [args[1], args[2], args[6]] : [args[3], args[4], args[5]];
  let sum = 0;
  for (let i = 0; i < n; i++) sum += counts[from + i];
  return sum;
}
const GL_BUFFERS = ["bufferData", "bufferSubData"];
const GL_TEXTURES = ["texImage2D", "texSubImage2D", "texImage3D", "texSubImage3D", "compressedTexImage2D"];
// Named render targets of the RenderSystem: [path, label].
const TARGET_NAMES = [
  [["groundProjection", "view"], "바닥 투영 깊이"],
  [["groundProjection", "art"], "바닥 투영 자국"],
  [["groundProjection", "lightArt"], "바닥 투영 빛"],
  [["groundProjection", "glowArt"], "바닥 투영 광채"],
];
const GL_ALLOCS = { createBuffer: "버퍼 생성", createTexture: "텍스처 생성", createVertexArray: "VAO 생성",
  texImage2D: "텍스처 업로드", texImage3D: "텍스처 업로드", compressedTexImage2D: "텍스처 업로드", bufferData: "버퍼 업로드" };
const SCREEN = "화면";
const resolve = (root, path) => path.reduce((o, key) => o?.[key], root);

export class RenderProbe {
  constructor(render, profiler) {
    this.render = render;
    this.profiler = profiler;
    const renderer = this.renderer = render.renderer, gl = this.gl = renderer.getContext();
    this.restores = [];
    this.labels = new WeakMap();
    this.targetNames = new Map();
    this.passKeys = new Map();
    for (const [path, label] of TARGET_NAMES) { const t = resolve(render, path); if (t) this.targetNames.set(t, label); }
    this.pass = SCREEN;
    this.inShadow = 0;
    this.drawing = null; // [source key, pass] of the draw in progress
    this.pending = [];
    this.segment = null;
    this.renderDepth = 0;
    this.lastDraw = -1;
    try { this.gpuName = gl.getParameter(gl.getExtension("WEBGL_debug_renderer_info").UNMASKED_RENDERER_WEBGL); }
    catch { this.gpuName = null; }
    // The ?ai-log GPU timer brackets the whole draw; queries cannot nest.
    this.heldTimer = render.gpuTimer || null;
    render.gpuTimer = null;
    this.ext = gl.getExtension("EXT_disjoint_timer_query_webgl2");
    this.gpuStatus = this.ext ? "supported" : "unsupported";
    // Object3Ds made so far (three's creation hook, creation-seal.js).
    this.objectSerial = () => creationSeal.created.Object3D;
    this.install();
  }
  install() {
    const { render, renderer, gl, profiler } = this, probe = this;
    for (const [label, path, key] of RENDER_SECTIONS) this.restores.push(profiler.watch(label, resolve(render, path), key));
    this.wrap(renderer.shadowMap, "render", (self, original, args) => {
      probe.inShadow++;
      probe.switchPass("그림자");
      probe.lastDraw = -1;
      try { return original.apply(self, args); } finally {
        probe.inShadow--;
        probe.lastDraw = -1;
        probe.switchPass(probe.targetPass());
      }
    });
    this.wrap(renderer, "setRenderTarget", (self, original, args) => {
      const value = original.apply(self, args);
      if (!probe.inShadow) probe.switchPass(probe.targetPass());
      return value;
    });
    // GPU segments only inside draws: CPU gaps between them are not GPU time.
    // A pass's CPU: three's render calls begun on its target (walk, states,
    // draws and uploads; a shadow map drawn inside counts to its caller).
    this.wrap(renderer, "render", (self, original, args) => {
      const top = probe.renderDepth++ === 0, start = top ? performance.now() : 0;
      if (top) probe.switchPass(probe.targetPass(), true);
      const pass = probe.pass;
      probe.lastDraw = -1;
      try { return original.apply(self, args); } finally {
        probe.lastDraw = -1;
        if (--probe.renderDepth === 0) {
          probe.closeSegment();
          const frame = profiler.current;
          if (frame) probe.passOf(frame, pass).cpu += performance.now() - start;
        }
      }
    });
    this.installThreeSteps();
    this.wrap(renderer, "renderBufferDirect", (self, original, args) => {
      const frame = profiler.current, arrived = performance.now();
      if (!frame) return original.apply(self, args);
      // Since the last draw of this render call: three's own per-object steps.
      if (probe.lastDraw >= 0) {
        const gap = arrived - probe.lastDraw;
        profiler.add(THREE_GAP, gap);
        profiler.addChildTime(gap);
      }
      const [, , geometry, material, object] = args, info = renderer.info.render;
      const key = probe.drawKey(object, material), calls = info.calls, triangles = info.triangles;
      const was = probe.drawing, start = performance.now();
      probe.drawing = key;
      probe.row = probe.rowOf(frame, key);
      // Three chose this material's program again (its parameters and cache
      // key rebuilt: CPU and garbage per draw) when the draw changed what it
      // keeps for the material: the program, the lights state it was chosen
      // under (a draw under another light set, e.g. another scene's), its
      // version (needsUpdate), or the output (a render target's colour space
      // or tone mapping). Counted per source, and by reason in frame.reselects.
      const kept = renderer.properties.get(material), program = kept.currentProgram,
        lights = kept.lightsStateVersion, version = kept.__version, output = kept.outputColorSpace, tone = kept.toneMapping;
      profiler.enter(THREE_DRAW);
      try { return original.apply(self, args); } finally {
        profiler.exit();
        if (program && (kept.currentProgram !== program || kept.lightsStateVersion !== lights || kept.__version !== version ||
            kept.outputColorSpace !== output || kept.toneMapping !== tone)) {
          probe.row[4]++;
          const why = kept.__version !== version ? "버전" : kept.lightsStateVersion !== lights ? "조명 상태" :
            kept.outputColorSpace !== output || kept.toneMapping !== tone ? "출력" : "변형";
          const reselects = frame.reselects ||= {};
          reselects[why + " · " + key] = (reselects[why + " · " + key] || 0) + 1;
        }
        const ms = performance.now() - start;
        probe.drawing = was;
        probe.lastDraw = performance.now();
        const row = frame.draws[key];
        probe.row = null;
        row[0] += info.calls - calls; row[1] += info.triangles - triangles; row[2] += ms;
        const pass = probe.passOf(frame, probe.pass);
        pass.calls += info.calls - calls; pass.triangles += info.triangles - triangles;
        if (probe.linked) {
          frame.compiles.push({ pass: probe.pass, source: key, programs: probe.linked, ms: Number(ms.toFixed(2)),
            geometry: geometry?.name || geometry?.type || "" });
          probe.linked = 0;
        }
      }
    });
    this.wrap(gl, "useProgram", (self, original, args) => {
      const frame = profiler.current;
      if (frame) {
        probe.passOf(frame, probe.pass).programs++;
        if (probe.row) probe.row[3]++;
      }
      return original.apply(self, args);
    });
    this.wrap(gl, "linkProgram", (self, original, args) => {
      const frame = profiler.current;
      if (frame) {
        if (probe.drawing) probe.linked = (probe.linked || 0) + 1;
        else frame.compiles.push({ pass: probe.pass, source: "(그리기 밖)", programs: 1, ms: null, geometry: "" });
      }
      return original.apply(self, args);
    });
    for (const [method, label] of Object.entries(GL_ALLOCS)) if (typeof gl[method] === "function")
      this.wrap(gl, method, (self, original, args) => {
        const frame = profiler.current;
        if (frame) {
          const key = label + " · " + (probe.drawing || "(그리기 밖)");
          frame.allocs[key] = (frame.allocs[key] || 0) + 1;
        }
        return original.apply(self, args);
      });
  }
  // three's own render steps as sections (THREE_WALK and the rest), and
  // its uploads by buffer: an attribute's upload is named once three
  // reports it (onUploadCallback, right after the GL call).
  installThreeSteps() {
    const { renderer, gl, profiler } = this, probe = this, lists = renderer.renderLists, patched = new WeakSet();
    const section = (owner, key, label) => this.wrap(owner, key, (self, original, args) => {
      if (!profiler.current) return original.apply(self, args);
      profiler.enter(label);
      try { return original.apply(self, args); } finally { profiler.exit(); }
    });
    if (lists) this.wrap(lists, "get", (self, original, args) => {
      const list = original.apply(self, args);
      if (patched.has(list)) return list;
      patched.add(list);
      const { init, finish } = list;
      list.init = function (...a) {
        const value = init.apply(this, a);
        if (profiler.current) { profiler.enter(THREE_WALK); probe.walking = true; }
        return value;
      };
      list.finish = function (...a) {
        if (probe.walking) { probe.walking = false; profiler.exit(); }
        return finish.apply(this, a);
      };
      section(list, "sort", THREE_SORT);
      this.restores.push(() => { list.init = init; list.finish = finish; });
      return list;
    });
    // The GL draw calls (three's BatchedMesh draws through WEBGL_multi_draw):
    // their CPU, the vertices they hand the vertex stage (index or vertex
    // count times instances: the draw source's row 6) and, with gpuPerDraw,
    // each one's GPU time.
    const multiDraw = gl.getExtension("WEBGL_multi_draw");
    for (const [owner, key] of [...GL_DRAWS.map(key => [gl, key]), ...MULTI_DRAWS.map(key => [multiDraw, key])])
      if (typeof owner?.[key] === "function") this.wrap(owner, key, (self, original, args) => {
        const frame = profiler.current;
        if (!frame) return original.apply(self, args);
        profiler.enter(THREE_CALL);
        probe.rowOf(frame, probe.drawing || "(그리기 밖)")[6] += drawnVertices(key, args);
        const query = probe.drawQuery(frame);
        try { return original.apply(self, args); } finally {
          if (query) gl.endQuery(probe.ext.TIME_ELAPSED_EXT);
          profiler.exit();
        }
      });
    const upload = (label, named) => (self, original, args) => {
      const frame = profiler.current;
      if (!frame) return original.apply(self, args);
      const start = performance.now();
      profiler.enter(label);
      try { return original.apply(self, args); } finally {
        profiler.exit();
        const ms = performance.now() - start, view = args.find(a => ArrayBuffer.isView(a));
        // bufferSubData(target, offset, data, from, length) sends a part of the array.
        const bytes = !view ? 0 : original.name === "bufferSubData" && args[4] ? args[4] * view.BYTES_PER_ELEMENT : view.byteLength;
        if (named) probe.pendingUpload = [ms, bytes];
        else probe.addUpload(frame, "텍스처 · " + (probe.drawing || "(그리기 밖)"), ms, bytes);
      }
    };
    for (const key of GL_BUFFERS) if (typeof gl[key] === "function") this.wrap(gl, key, upload(BUFFER_UPLOAD, true));
    for (const key of GL_TEXTURES) if (typeof gl[key] === "function") this.wrap(gl, key, upload(TEXTURE_UPLOAD, false));
    for (const owner of [THREE.BufferAttribute.prototype, THREE.InterleavedBuffer.prototype])
      this.wrap(owner, "onUploadCallback", (self, original, args) => {
        const frame = profiler.current, pending = probe.pendingUpload;
        if (frame && pending) {
          probe.pendingUpload = null;
          const name = self.name || `${self.constructor.name} ×${self.itemSize ?? self.stride}`;
          probe.addUpload(frame, "버퍼 · " + name + " · " + (probe.drawing || "(그리기 밖)"), pending[0], pending[1]);
        }
        return original.apply(self, args);
      });
  }
  // A draw source's row: calls, triangles, CPU submit ms, program switches,
  // program re-selections, GPU ms (gpuPerDraw only), vertices.
  rowOf(frame, key) {
    return frame.draws[key] ||= [0, 0, 0, 0, 0, 0, 0];
  }
  // gpuPerDraw: one timer query around this GL draw call (pass segments are
  // not opened then: queries cannot nest).
  drawQuery(frame) {
    const { ext, gl } = this;
    if (!this.profiler.gpuPerDraw || !ext || this.gpuStatus === "disjoint") return null;
    this.closeSegment();
    const query = gl.createQuery(), key = this.drawing || "(그리기 밖)";
    this.rowOf(frame, key);
    gl.beginQuery(ext.TIME_ELAPSED_EXT, query);
    this.pending.push([query, frame, this.pass, key]);
    return query;
  }
  passOf(frame, pass) {
    return frame.passes[pass] ||= { calls: 0, triangles: 0, programs: 0, cpu: 0 };
  }
  addUpload(frame, key, ms, bytes) {
    const row = (frame.uploads ||= {})[key] ||= [0, 0, 0];
    row[0]++; row[1] += bytes / 1024; row[2] += ms;
  }
  wrap(owner, key, callback) {
    const original = owner[key], own = Object.hasOwn(owner, key);
    owner[key] = function (...args) { return callback(this, original, args); };
    this.restores.push(() => { if (own) owner[key] = original; else delete owner[key]; });
  }
  targetPass() {
    const target = this.renderer.getRenderTarget();
    if (!target) return SCREEN;
    let name = this.targetNames.get(target);
    if (!name) {
      name = target.texture?.name || `렌더 타깃 ${target.width}×${target.height}`;
      this.targetNames.set(target, name);
    }
    return name;
  }
  // A draw's row: its source, under its pass when not the screen's
  // ("[바닥 투영 깊이] World / Greybox › ... · material"): what each pass
  // draws, not one row for a source drawn by several passes.
  drawKey(object, material) {
    const source = this.sourceOf(object, material), pass = this.pass;
    if (pass === SCREEN) return source;
    let keys = this.passKeys.get(pass);
    if (!keys) this.passKeys.set(pass, keys = new Map());
    let key = keys.get(source);
    if (!key) keys.set(source, key = `[${pass}] ${source}`);
    return key;
  }
  // "scene branch › nearest named node · material", cached per object.
  sourceOf(object, material) {
    let byMaterial = this.labels.get(object);
    if (!byMaterial) this.labels.set(object, byMaterial = new Map());
    let key = byMaterial.get(material);
    if (key) return key;
    let top = object, named = object.name ? object : null;
    while (top.parent && !top.parent.isScene) { top = top.parent; if (!named && top.name) named = top; }
    const branch = top.name || top.type, node = named && named !== top ? " › " + named.name : "";
    key = `${branch}${node} · ${material.name || material.type}${object.isInstancedMesh ? " (인스턴스)" : ""}`;
    byMaterial.set(material, key);
    return key;
  }
  switchPass(pass, open = false) {
    this.pass = pass;
    if (this.segment || open) this.openSegment(pass);
  }
  openSegment(pass) {
    this.closeSegment();
    const { ext, gl } = this, frame = this.profiler.current;
    if (!ext || !frame || this.gpuStatus === "disjoint" || this.profiler.gpuPerDraw) return;
    const query = gl.createQuery();
    gl.beginQuery(ext.TIME_ELAPSED_EXT, query);
    this.segment = [query, frame, pass];
  }
  closeSegment() {
    if (!this.segment) return;
    this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    this.pending.push(this.segment);
    this.segment = null;
  }
  endFrame(frame) {
    this.closeSegment();
    if (frame) frame.counts = this.render.frameCounts?.() ?? null;
    const { gl, ext } = this;
    if (!ext) return;
    if (gl.getParameter(ext.GPU_DISJOINT_EXT)) {
      for (const [query] of this.pending) gl.deleteQuery(query);
      this.pending.length = 0;
      return;
    }
    while (this.pending.length && gl.getQueryParameter(this.pending[0][0], gl.QUERY_RESULT_AVAILABLE)) {
      const [query, frame, pass, key] = this.pending.shift(), ms = gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6;
      frame.gpu[pass] = (frame.gpu[pass] || 0) + ms;
      if (key) frame.draws[key][5] += ms;
      gl.deleteQuery(query);
    }
  }
  dispose() {
    this.closeSegment();
    for (const [query] of this.pending) this.gl.deleteQuery(query);
    this.pending.length = 0;
    for (const restore of this.restores.reverse()) restore();
    this.restores.length = 0;
    this.render.gpuTimer = this.heldTimer;
  }
}
