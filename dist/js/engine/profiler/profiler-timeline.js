// The profiler's rolling frame graph: one bar per frame (its on-screen time,
// stacked by CPU group, the rest of the bar is waiting: GPU, vsync, the
// browser; with GPU sync on, the GPU wait stacks on the CPU in red),
// a GPU-timer tick per frame, 60/30 FPS guides, and a lane above for
// frames with gameplay events: a first-in-raid event type bright, other
// uncommon types dim. Event types in most frames (per-frame view work) are
// routine and not marked.
export const GROUPS = [
  ["규칙", /^규칙: /, "#6fb3d9"],
  ["뷰 이벤트", /^뷰: /, "#e2b554"],
  ["렌더 CPU", /^렌더/, "#8bd07a"],
  ["그 밖 CPU", /./, "#c98bd8"],
];
const LANE = 16, GUIDES = [16.7, 33.3];

export function groupOf(label) {
  return GROUPS.findIndex(([, pattern]) => pattern.test(label));
}

export class ProfilerTimeline {
  constructor(parent, onPick) {
    this.canvas = document.createElement("canvas");
    this.canvas.className = "profiler-timeline";
    parent.append(this.canvas);
    this.ctx = this.canvas.getContext("2d");
    this.visible = [];
    this.selected = null;
    this.canvas.addEventListener("pointerdown", (event) => {
      const rect = this.canvas.getBoundingClientRect(), frames = this.visible;
      if (!frames.length) return;
      const at = Math.floor((event.clientX - rect.left) / rect.width * this.slots) - (this.slots - frames.length);
      const frame = frames[Math.max(0, Math.min(frames.length - 1, at))];
      if (frame) onPick(frame);
    });
  }
  // Event types in at least half of the shown frames.
  routine(frames) {
    const counts = new Map();
    for (const frame of frames) for (const type in frame.events) counts.set(type, (counts.get(type) || 0) + 1);
    const common = new Set();
    for (const [type, count] of counts) if (count >= frames.length / 2) common.add(type);
    return common;
  }
  draw(frames, slots) {
    const { canvas, ctx } = this, ratio = devicePixelRatio || 1;
    const width = Math.max(1, Math.round(canvas.clientWidth * ratio)), height = Math.max(1, Math.round(canvas.clientHeight * ratio));
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    this.slots = slots;
    this.visible = frames = frames.slice(-slots);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const w = canvas.clientWidth, h = canvas.clientHeight, graph = h - LANE;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#0a1418";
    ctx.fillRect(0, 0, w, h);
    let top = 40;
    for (const frame of frames) top = Math.max(top, frame.wall ?? frame.cpuMs);
    top = Math.min(top, 250);
    const y = ms => LANE + graph - Math.min(ms, top) / top * graph, bar = w / slots;
    const common = this.routine(frames);
    frames.forEach((frame, i) => {
      const x = (slots - frames.length + i) * bar, sums = [0, 0, 0, 0];
      for (const label in frame.cpu) sums[groupOf(label)] += frame.cpu[label];
      const total = frame.wall ?? frame.cpuMs;
      ctx.fillStyle = "#2a3a40";
      ctx.fillRect(x, y(total), Math.max(1, bar - .5), LANE + graph - y(total));
      let base = 0;
      sums.forEach((ms, g) => {
        ctx.fillStyle = GROUPS[g][2];
        ctx.fillRect(x, y(base + ms), Math.max(1, bar - .5), y(base) - y(base + ms));
        base += ms;
      });
      if (frame.gpuWait) {
        ctx.fillStyle = "#d9605f";
        ctx.fillRect(x, y(base + frame.gpuWait), Math.max(1, bar - .5), y(base) - y(base + frame.gpuWait));
      }
      let gpu = 0;
      for (const pass in frame.gpu) gpu += frame.gpu[pass];
      if (gpu) { ctx.fillStyle = "#ff6b6b"; ctx.fillRect(x, y(gpu) - 1, Math.max(1, bar - .5), 2); }
      const marks = Object.keys(frame.events).filter(type => !common.has(type));
      if (frame.firsts.length || marks.length) {
        ctx.fillStyle = frame.firsts.length ? "#ffe08a" : "#7f8f86";
        ctx.fillRect(x, 3, Math.max(2, bar - .5), LANE - 6);
      }
      if (frame.compiles.length) { ctx.fillStyle = "#ff4f9a"; ctx.fillRect(x, LANE - 3, Math.max(2, bar - .5), 3); }
      if (frame === this.selected) {
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 1;
        ctx.strokeRect(x - 1.5, 1, bar + 2, h - 2);
      }
    });
    ctx.font = "10px monospace";
    for (const ms of GUIDES) if (ms < top) {
      ctx.strokeStyle = "#ffffff40";
      ctx.beginPath(); ctx.moveTo(0, y(ms)); ctx.lineTo(w, y(ms)); ctx.stroke();
      ctx.fillStyle = "#ffffff90";
      ctx.fillText(ms.toFixed(1) + " ms", 4, y(ms) - 2);
    }
    ctx.fillStyle = "#ffffff90";
    ctx.fillText(top.toFixed(0) + " ms", 4, LANE + 10);
  }
}
