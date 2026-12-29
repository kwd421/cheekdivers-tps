let active = null;
export function random() { return active ? active.random() : Math.random(); }
// Deterministic work clock for existing deadline-based navigation; calibrated
// against c20de3fc perf-crowd (docs/w6a-perf-results.json), not wall time.
export function navigationNow() { return active ? (active.work += .012) : performance.now(); }
export function simulationId() {
  return active ? `sim-${active.seed}-${active.ids++}` : globalThis.crypto?.randomUUID?.();
}
export function createContext(seed) {
  let state = seed | 0;
  const context = {
    seed, ids: 0, work: 0,
    reserveIds(value) {
      if (typeof value === "string" && value.startsWith(`sim-${seed}-`)) {
        const serial = Number(value.slice(`sim-${seed}-`.length));
        if (Number.isInteger(serial)) context.ids = Math.max(context.ids, serial + 1);
      } else if (value && typeof value === "object") {
        for (const child of Object.values(value)) context.reserveIds(child);
      }
    },
    random() {
      state = state + 0x6d2b79f5 | 0;
      let t = Math.imul(state ^ state >>> 15, 1 | state);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    },
    run(fn, receiver) {
      const previous = active;
      active = context;
      try { return fn.call(receiver); } finally { active = previous; }
    },
  };
  return context;
}
