// Reduces a V8 CPU profile of the development bundle (dist/game.js, built
// unminified by `node build.mjs --dev-api`) to shares of main-thread time.
// esbuild heads every bundled module with a "  // <path>" comment, so a
// sample's line number maps back to its source module; a frame is then named
// "function@module" (e.g. "update@rules/ai/system.js"), which does not move
// when other code grows. Used by perf-crowd.mjs.

// [first bundle line (0-based), module] sorted by line.
export function bundleModules(bundle) {
  const out = [];
  const lines = bundle.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const m = /^ {2}\/\/ (\S+\.(?:js|mjs|cjs))$/.exec(lines[i]);
    if (m) out.push([i, m[1].replace(/^dist\/js\//, "").replace(/^.*node_modules\//, "")]);
  }
  if (!out.length) throw new Error("no module comments in the bundle (minified build?)");
  return out;
}

function moduleAt(modules, line) {
  let lo = 0, hi = modules.length - 1, found = "?";
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (modules[mid][0] <= line) { found = modules[mid][1]; lo = mid + 1; } else hi = mid - 1;
  }
  return found;
}

// Function key of every profile node: "name@module", or V8's own "(idle)",
// "(program)", "(garbage collector)", or "name@native" for built-ins.
function nodeKeys(profile, modules) {
  const keys = new Map();
  for (const node of profile.nodes) {
    const { functionName, url, lineNumber } = node.callFrame;
    const name = functionName || "(anonymous)";
    keys.set(node.id, !url ? (name.startsWith("(") ? name : name + "@native")
      : /\/game\.js(\?|$)/.test(url) ? `${name}@${moduleAt(modules, lineNumber)}` : `${name}@${url.replace(/^.*\//, "")}`);
  }
  return keys;
}

// Every sample's stack (root first) as keys, with the sample's duration.
function* samples(profile, modules) {
  const keys = nodeKeys(profile, modules), parent = new Map();
  for (const node of profile.nodes) for (const child of node.children || []) parent.set(child, node.id);
  const stacks = new Map();
  const stackOf = (id) => {
    if (!stacks.has(id)) {
      const stack = [];
      for (let x = id; x !== undefined; x = parent.get(x)) stack.push(keys.get(x));
      stacks.set(id, stack.reverse());
    }
    return stacks.get(id);
  };
  const deltas = profile.timeDeltas || [], n = profile.samples.length;
  const mean = n > 1 ? (profile.endTime - profile.startTime) / n : 1;
  for (let i = 0; i < n; i++) yield { stack: stackOf(profile.samples[i]), ms: (deltas[i + 1] ?? mean) / 1000 };
}

// The report rows. A row counts a sample when its stack holds a frame that
// matches one of `match` ("name@module suffix"); with `within`, only below
// the row named there. Depth is indentation only. When a row finds nothing,
// the function was renamed or moved: fix its pattern here.
const THREE = "three/build/three.module.js";
export const ITEMS = [
  { id: "frame", label: "frame total", depth: 0, match: ["frame@rules/game/frame-loop.js", "frame@view/game/frame-loop.js"] },
  { id: "idle", label: "idle (of wall time)", depth: 0, match: ["(idle)"] },
  { id: "draw", label: "render (draw step)", depth: 0, match: ["render@engine/core/renderer.js"] },
  { id: "three", label: "three render", depth: 1, within: "draw", match: [`WebGLRenderer.render@${THREE}`] },
  { id: "renderObjects", label: "renderObjects", depth: 2, within: "three", match: [`renderObjects@${THREE}`] },
  { id: "sceneMatrices", label: "scene matrix update", depth: 1, within: "draw", match: ["scene.updateMatrixWorld@engine/core/renderer.js", "updateSceneWorldMatrices@engine/core/renderer.js"] },
  { id: "project", label: "projectObject", depth: 2, within: "three", match: [`projectObject@${THREE}`] },
  { id: "simulation", label: "simulation", depth: 0, match: ["simulate@rules/game/frame-loop.js", "simulate@view/game/frame-loop.js"] },
  { id: "workerPresentation", label: "Worker bridge + presentation", depth: 1, within: "simulation", match: ["update@view/game/worker-client.js"] },
  { id: "workerMirror", label: "Worker mirror apply", depth: 2, within: "workerPresentation", match: ["applyWorkerState@view/game/worker-mirror.js"] },
  { id: "ai", label: "AI update", depth: 1, within: "simulation", match: ["update@rules/ai/system.js"] },
  { id: "enemy", label: "enemy update", depth: 2, within: "ai", match: ["update@rules/ai/enemy.js"] },
  { id: "pose", label: "enemy pose (view)", depth: 2, within: "ai", match: ["pose@view/ai/enemy-view.js"] },
  { id: "pathing", label: "pathing", depth: 2, within: "ai", match: ["advancePaths@rules/ai/scheduling.js"] },
  { id: "combat", label: "combat update", depth: 1, within: "simulation", match: ["update@rules/combat/combat-system.js"] },
  { id: "overlay", label: "2D overlay", depth: 0, match: ["draw@ui/combat/combat-feedback-draw.js", "drawHealthHud@ui/combat/combat-feedback.js"] },
  { id: "feedback", label: "combat feedback draw", depth: 1, match: ["draw@ui/combat/combat-feedback-draw.js"] },
  { id: "aim", label: "aim draw", depth: 2, within: "feedback", match: ["draw@ui/combat/aim-rig-draw.js"] },
  { id: "health", label: "health HUD", depth: 1, match: ["drawHealthHud@ui/combat/combat-feedback.js"] },
  { id: "program", label: "(program)", depth: 0, match: ["(program)"] },
  { id: "gc", label: "GC", depth: 0, match: ["(garbage collector)"] },
];

const frameMatches = (key, patterns) => patterns.some((p) => {
  if (!p.includes("@")) return key === p;
  const at = key.lastIndexOf("@"), mark = p.lastIndexOf("@");
  const mod = key.slice(at + 1), want = p.slice(mark + 1);
  return key.slice(0, at) === p.slice(0, mark) && (mod === want || mod.endsWith("/" + want));
});

// Index in the stack of the first frame for the row (respecting `within`), or -1.
function rowFrame(stack, item, byId, memo) {
  if (memo.has(item.id)) return memo.get(item.id);
  let from = 0;
  if (item.within) { const at = rowFrame(stack, byId.get(item.within), byId, memo); from = at < 0 ? Infinity : at + 1; }
  let found = -1;
  for (let i = from; i < stack.length; i++) if (frameMatches(stack[i], item.match)) { found = i; break; }
  memo.set(item.id, found);
  return found;
}

export function reduceProfile(profile, modules) {
  const byId = new Map(ITEMS.map((item) => [item.id, item]));
  const sums = Object.fromEntries(ITEMS.map((item) => [item.id, 0]));
  let total = 0, count = 0;
  for (const { stack, ms } of samples(profile, modules)) {
    total += ms; count++;
    const memo = new Map();
    for (const item of ITEMS) if (rowFrame(stack, item, byId, memo) >= 0) sums[item.id] += ms;
  }
  // Idle swings with GPU waits and other Chrome processes, so it is a share of
  // wall time and every other row a share of the busy (non-idle) time.
  const busy = total - sums.idle;
  const items = Object.fromEntries(ITEMS.map((item) => [item.id, (item.id === "idle" ? sums.idle / total : sums[item.id] / busy) || 0]));
  return { items, samples: count, spanMs: total, missing: ITEMS.filter((item) => !sums[item.id]).map((item) => item.label) };
}

// Heaviest functions by inclusive share, for finding new rows.
export function topFunctions(profile, modules, count) {
  const sums = new Map();
  let total = 0;
  for (const { stack, ms } of samples(profile, modules)) {
    total += ms;
    for (const key of new Set(stack)) sums.set(key, (sums.get(key) || 0) + ms);
  }
  return [...sums].sort((a, b) => b[1] - a[1]).slice(0, count).map(([key, ms]) => [key, ms / total]);
}

// Heaviest functions by self time (the sample's top frame), in milliseconds;
// with `within`, only samples whose stack holds a frame starting (a function)
// or ending (a module, "@path") with it.
export function selfFunctions(profile, modules, count, within = null) {
  const sums = new Map();
  for (const { stack, ms } of samples(profile, modules)) {
    if (within && !stack.some((key) => key.startsWith(within) || key.endsWith(within))) continue;
    const key = stack.at(-1);
    if (key !== "(idle)") sums.set(key, (sums.get(key) || 0) + ms);
  }
  return [...sums].sort((a, b) => b[1] - a[1]).slice(0, count);
}
