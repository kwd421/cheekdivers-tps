import { RenderProbe } from "./render-probe.js";
import { profiler as sharedProfiler } from "./frame-profiler.js";
import { ProfilerTimeline, GROUPS, groupOf } from "./profiler-timeline.js";
import { saveJSON } from "./save-json.js";

// The profiler window (F9, or ?profiler from load): the rolling frame graph
// on top; click a bar (or "가장 느린 프레임") for that frame's breakdown:
// CPU sections, GPU per pass, draws by source (sortable), its events,
// shader links, GL allocations and new objects. "JSON 저장" exports the
// recorded frames. Closing it removes every hook (no cost while closed).
const SLOTS = 600, REPAINT_MS = 200, DRAW_ROWS = 60;
const STYLE = `
.profiler-panel{position:fixed;left:8px;right:8px;bottom:8px;height:min(56vh,560px);z-index:400;display:flex;flex-direction:column;
  gap:6px;padding:8px;box-sizing:border-box;background:#0d1a1ff2;border:1px solid #5d7a74;border-radius:6px;color:#dfe8e2;
  font:11px/1.35 ui-monospace,Consolas,monospace;pointer-events:auto}
.profiler-panel[hidden]{display:none}
.profiler-bar{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.profiler-bar b{font-size:12px;color:#f3e2b0;margin-right:6px}
.profiler-bar button{padding:3px 8px;border:1px solid #7d978d;border-radius:3px;background:#22383a;color:#eee6cf;font:inherit;cursor:pointer}
.profiler-bar button[aria-pressed=true]{background:#5a3030;border-color:#d98b8b}
.profiler-bar span{color:#a9bdb5}
.profiler-legend i{display:inline-block;width:9px;height:9px;margin:0 3px 0 8px;vertical-align:-1px}
.profiler-timeline{width:100%;height:118px;flex:none;cursor:crosshair;border:1px solid #33484a}
.profiler-detail{flex:1;min-height:0;display:grid;grid-template-columns:1.1fr 1fr 2fr 1.3fr;gap:8px}
.profiler-detail section{min-height:0;overflow:auto;border:1px solid #2c4043;padding:4px 6px}
.profiler-detail h4{margin:0 0 4px;font-size:11px;color:#f3e2b0;position:sticky;top:0;background:#0d1a1f}
.profiler-detail table{width:100%;border-collapse:collapse}
.profiler-detail td,.profiler-detail th{padding:1px 4px;text-align:right;white-space:nowrap}
.profiler-detail td:first-child,.profiler-detail th:first-child{text-align:left;white-space:normal;word-break:break-all}
.profiler-detail th{color:#a9bdb5;font-weight:normal;cursor:pointer;user-select:none}
.profiler-detail tr.first td{color:#ffe08a}
.profiler-detail .warn{color:#ff8fb8}
@media(max-width:900px){.profiler-detail{grid-template-columns:1fr 1fr}}`;

const ms = (value) => value == null ? "-" : value.toFixed(2);
const sum = (values) => Object.values(values).reduce((a, b) => a + (typeof b === "number" ? b : 0), 0);
const escape = (text) => String(text).replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);

const kb = v => v ? Math.round(v).toString() : "0";
export class ProfilerPanel {
  constructor(render, profiler = sharedProfiler) {
    this.profiler = profiler;
    profiler.attach(render, (target, owner) => new RenderProbe(target, owner));
    this.recording = true;
    this.selected = null;
    this.drawSort = 2;
    if (!document.getElementById("profiler-style")) {
      const style = document.createElement("style");
      style.id = "profiler-style";
      style.textContent = STYLE;
      document.head.append(style);
    }
    const root = this.root = document.createElement("div");
    root.className = "profiler-panel";
    root.hidden = true;
    root.innerHTML = `<div class="profiler-bar"><b>프로파일러</b>
      <button data-act="record" aria-pressed="false">멈춤</button><button data-act="worst">가장 느린 프레임</button>
      <button data-act="latest">최신</button><button data-act="clear">지우기</button><button data-act="save">JSON 저장</button>
      <button data-act="sync" aria-pressed="false" title="프레임마다 gl.finish로 GPU가 끝날 때까지 기다려 잰다(파이프라인이 멈춰 FPS가 조금 내려감)">GPU 동기 측정</button>
      <button data-act="draw-gpu" aria-pressed="false" title="드로마다 GPU 타이머를 따로 건다(그리기 출처별 GPU ms; 패스 GPU는 드로 합, 지우기·MSAA 해석 빠짐)">드로별 GPU</button>
      <button data-act="close">닫기 (F9)</button><span data-summary></span>
      <span class="profiler-legend">${GROUPS.map(([name, , color]) => `<i style="background:${color}"></i>${name}`).join("")}
      <i style="background:#ff6b6b"></i>GPU <i style="background:#ffe08a"></i>처음 나온 사건 <i style="background:#ff4f9a"></i>셰이더 링크</span></div>`;
    this.summary = root.querySelector("[data-summary]");
    this.timeline = new ProfilerTimeline(root, (frame) => { this.recording = false; this.select(frame); this.syncButtons(); });
    this.detail = document.createElement("div");
    this.detail.className = "profiler-detail";
    root.append(this.detail);
    // Clicks on the window never reach the game under it.
    for (const type of ["pointerdown", "mousedown", "click", "wheel", "contextmenu"])
      root.addEventListener(type, (event) => event.stopPropagation());
    root.addEventListener("click", (event) => this.act(event.target.closest("button")?.dataset.act, event));
    this.detail.addEventListener("click", (event) => {
      const column = event.target.closest("th")?.dataset.sort;
      if (column === undefined) return;
      this.drawSort = Number(column);
      this.paintDetail();
    });
    document.body.append(root);
    window.addEventListener("keydown", (event) => {
      if (event.code !== "F9" || event.repeat || event.ctrlKey || event.altKey || event.metaKey) return;
      event.preventDefault();
      this.toggle();
    });
    this.timer = null;
    if (new URLSearchParams(location.search).has("profiler")) this.open();
  }
  toggle() { if (this.root.hidden) this.open(); else this.close(); }
  open() {
    this.root.hidden = false;
    this.profiler.setEnabled(true);
    this.recording = true;
    this.syncButtons();
    this.timer ??= setInterval(() => this.paint(), REPAINT_MS);
  }
  close() {
    this.root.hidden = true;
    this.profiler.setEnabled(false);
    clearInterval(this.timer);
    this.timer = null;
  }
  act(action) {
    const { profiler } = this;
    if (action === "record") this.recording = !this.recording;
    else if (action === "worst") { this.recording = false; this.select(profiler.worst()[0] || null); }
    else if (action === "latest") { this.recording = true; }
    else if (action === "clear") { profiler.clear(); this.selected = null; }
    else if (action === "save") this.save();
    else if (action === "sync") profiler.syncGpu = !profiler.syncGpu;
    else if (action === "draw-gpu") profiler.gpuPerDraw = !profiler.gpuPerDraw;
    else if (action === "close") this.close();
    else return;
    this.syncButtons();
    this.paint();
  }
  syncButtons() {
    const button = this.root.querySelector('[data-act="record"]');
    button.setAttribute("aria-pressed", String(!this.recording));
    button.textContent = this.recording ? "멈춤" : "다시 기록";
    this.root.querySelector('[data-act="sync"]').setAttribute("aria-pressed", String(this.profiler.syncGpu));
    this.root.querySelector('[data-act="draw-gpu"]').setAttribute("aria-pressed", String(this.profiler.gpuPerDraw));
  }
  save() { saveJSON("reedline-profile", this.profiler); }
  select(frame) {
    this.selected = frame;
    this.timeline.selected = frame;
    this.paintDetail();
  }
  // The profiler keeps recording while the view is held on a frame.
  paint() {
    if (this.root.hidden) return;
    const { frames } = this.profiler;
    if (this.recording) {
      this.timeline.draw(frames, SLOTS);
      this.select(frames.findLast(frame => frame.wall !== null) || null);
    } else this.timeline.draw(this.frozen ||= frames.slice(), SLOTS);
    if (this.recording) this.frozen = null;
    const walls = frames.map(f => f.wall).filter(v => v !== null).sort((a, b) => a - b);
    const median = walls[walls.length >> 1], worst = walls.at(-1);
    this.summary.textContent = `${frames.length}프레임 · 중앙 ${ms(median)} ms · 최악 ${ms(worst)} ms · GPU 타이머 ${this.profiler.probe?.gpuStatus ?? "꺼짐"}`;
  }
  paintDetail() {
    const frame = this.selected;
    if (!frame) { this.detail.innerHTML = "<section>프레임 없음</section>"; return; }
    const gpuTotal = sum(frame.gpu);
    const cpu = Object.entries(frame.cpu).sort((a, b) => b[1] - a[1]);
    const groupTotals = GROUPS.map(() => 0);
    for (const [label, value] of cpu) groupTotals[groupOf(label)] += value;
    const passes = new Set([...Object.keys(frame.passes), ...Object.keys(frame.gpu)]);
    const draws = Object.entries(frame.draws).sort((a, b) => b[1][this.drawSort] - a[1][this.drawSort]);
    const events = Object.entries(frame.events).sort((a, b) => b[1] - a[1]);
    const allocs = Object.entries(frame.allocs).sort((a, b) => b[1] - a[1]);
    const uploads = Object.entries(frame.uploads || {}).sort((a, b) => b[1][2] - a[1][2]);
    const head = (label, sort) => `<th data-sort="${sort}">${label}${this.drawSort === sort ? " ▼" : ""}</th>`;
    this.detail.innerHTML = `
      <section><h4>#${frame.i} · 화면 ${ms(frame.wall)} ms · CPU ${ms(frame.cpuMs)} ms</h4><table>
        <tr><td>[GPU 끝까지 대기${frame.gpuWait === undefined ? " · 동기 측정 꺼짐" : ""}]</td><td>${ms(frame.gpuWait)}</td></tr>
        <tr><td>[프레임 사이: 브라우저 스타일·레이아웃·페인트·합성·표시·vsync]</td><td>${ms(frame.between)}</td></tr>
        ${Object.entries(frame.waits || {}).map(([label, value]) => `<tr><td>&nbsp;› ${escape(label)}</td><td>${ms(value)}</td></tr>`).join("")}
        ${frame.heap ? `<tr class="${frame.heap.gcIn || frame.heap.gcAfter ? "warn" : ""}"><td>[JS 힙: 할당 ${kb(frame.heap.alloc)} KB · GC 회수 프레임 안 ${kb(frame.heap.gcIn)} KB / 프레임 뒤 ${kb(frame.heap.gcAfter)} KB${this.profiler.heapPrecise() ? "" : " · 대략값(정밀 측정 꺼짐)"}]</td><td></td></tr>` : ""}
        ${frame.longFrame ? `<tr class="warn"><td>[긴 프레임 ${ms(frame.longFrame.ms)} ms: 스크립트 ${ms(frame.longFrame.script)} · rAF ${ms(frame.longFrame.animationFrames)} · 스타일·레이아웃 ${ms(frame.longFrame.styleLayout)}]</td><td></td></tr>` : ""}
        ${GROUPS.map(([name], g) => `<tr><td>[${name}]</td><td>${ms(groupTotals[g])}</td></tr>`).join("")}
        ${cpu.map(([label, value]) => `<tr><td>${escape(label)}</td><td>${ms(value)}</td></tr>`).join("")}</table></section>
      <section><h4>GPU 패스 ${gpuTotal ? ms(gpuTotal) + " ms" : "(결과 대기 / 지원 안 됨)"}</h4><table>
        <tr><th>패스</th><th>GPU ms</th><th>CPU ms</th><th>드로</th><th>삼각형</th><th>프로그램</th></tr>
        ${[...passes].map(pass => { const p = frame.passes[pass] || {}; return `<tr><td>${escape(pass)}</td><td>${ms(frame.gpu[pass])}</td><td>${ms(p.cpu)}</td><td>${p.calls ?? "-"}</td><td>${p.triangles ?? "-"}</td><td>${p.programs ?? "-"}</td></tr>`; }).join("")}
        </table></section>
      <section><h4>그리기 출처 (${draws.length}) · 드로 ${sum(Object.fromEntries(draws.map(([k, v]) => [k, v[0]])))}</h4><table>
        <tr><th>출처 › 노드 · 재질</th>${head("드로", 0)}${head("삼각형", 1)}${head("CPU ms", 2)}${head("셰이더 전환", 3)}${head("GPU ms", 5)}${head("정점", 6)}</tr>
        ${draws.slice(0, DRAW_ROWS).map(([key, [calls, tris, cost, programs, , gpu, vertices]]) => `<tr><td>${escape(key)}</td><td>${calls}</td><td>${tris}</td><td>${ms(cost)}</td><td>${programs}</td><td>${this.profiler.gpuPerDraw || gpu ? ms(gpu) : "-"}</td><td>${vertices ?? "-"}</td></tr>`).join("")}
        </table></section>
      <section><h4>이 프레임의 일</h4><table>
        <tr><th>사건 (뷰 이벤트)</th><th>수</th></tr>
        ${events.map(([type, count]) => `<tr class="${frame.firsts.includes(type) ? "first" : ""}"><td>${escape(type)}${frame.firsts.includes(type) ? " (처음)" : ""}</td><td>${count}</td></tr>`).join("")}
        <tr><th>셰이더 링크</th><th>ms</th></tr>
        ${frame.compiles.map(c => `<tr class="warn"><td>${escape(c.pass)} · ${escape(c.source)} ×${c.programs}</td><td>${ms(c.ms)}</td></tr>`).join("") || "<tr><td>없음</td><td></td></tr>"}
        <tr><th>GL 생성·업로드</th><th>수</th></tr>
        ${allocs.map(([key, count]) => `<tr class="warn"><td>${escape(key)}</td><td>${count}</td></tr>`).join("") || "<tr><td>없음</td><td></td></tr>"}
        <tr><th>업로드 (버퍼·텍스처 · 출처)</th><th>회 · KB · ms</th></tr>
        ${uploads.slice(0, DRAW_ROWS).map(([key, [count, size, cost]]) => `<tr><td>${escape(key)}</td><td>${count} · ${kb(size)} · ${ms(cost)}</td></tr>`).join("") || "<tr><td>없음</td><td></td></tr>"}
        <tr><td>새 Object3D</td><td class="${frame.objects ? "warn" : ""}">${frame.objects}</td></tr>
        ${Object.entries(frame.counts || {}).map(([label, value]) => `<tr><td>${escape(label)}</td><td>${value}</td></tr>`).join("")}</table></section>`;
  }
}
