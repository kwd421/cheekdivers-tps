// Update-rate LOD (Unreal's update rate optimisation, Unity's animator
// culling): work for a thing done at most `hz` times per second of the
// caller's clock, by its distance (rows: { within, hz }, the nearest row
// that fits; the first row's rate when none does). Each owner gets its own
// offset in the cycle so the work spreads over frames. A change of the
// owner's key (what it shows: pose name, clip) is due at once.
export class UpdateRate {
  constructor(rows) {
    this.rows = rows;
    this.owners = 0;
  }
  // state: the owner's record (kept by the caller, filled here).
  due(state, distanceSq, time, key = null, subkey = null) {
    let hz = this.rows[0].hz;
    for (const row of this.rows) if (distanceSq <= row.within * row.within) { hz = row.hz; break; }
    state.offset ??= (this.owners++ * 0.618034) % 1;
    const tick = Math.floor(time * hz + state.offset);
    if (tick === state.tick && key === state.key && subkey === state.subkey) return false;
    state.tick = tick;
    state.key = key;
    state.subkey = subkey;
    return true;
  }
}
