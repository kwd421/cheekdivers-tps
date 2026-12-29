import { profiler } from "../../engine/profiler/frame-profiler.js";
import { hitches } from "../../engine/profiler/hitch-recorder.js";
export const raidLaunchToolMethods = {
  traversalDiagnostics(traversal) {
      // ?raid-handles gives the same handles without ?ai-log's own diagnostics
      // (their per-frame logging would be measured as game cost).
      if (globalThis.__REEDLINE_DEV_API__ && (this.frameDiagnostics || new URLSearchParams(location.search).has("raid-handles")))
        Object.assign(window, { __reedlineRaid: traversal, __reedlineProfiler: profiler, __reedlineHitches: hitches }); // diagnostics-only console handles
  },
  raidStartDiagnostics(selected, reusedPreview, mapReady, setupStart, traversalStart) {
      if (this.frameDiagnostics) console.info("[REEDLINE RAID START] " + JSON.stringify({
        map:selected, reusedPreview, mapMs:Number((mapReady-setupStart).toFixed(2)),
        traversalMs:Number((performance.now()-traversalStart).toFixed(2)),
      }));
  },
};
