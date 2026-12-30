import { qSlerp } from "./pose-math.js";

// The pose's last step, after IK and kick (Unreal's Inertialization in
// place, without its extrapolation): when the pose's source changes (a clip
// starts or ends, another takes over) the last output shown is held and the
// new output eases out of it over `seconds` (smoothstep; rotations slerped
// from the held one, positions lerped), so a throw or a roll does not snap
// back to the stance. Two sources are never evaluated together.
// Per frame: source(clock, at, ...key) -> apply(pose, clock, at) -> (steps
// after the fade) -> keep(pose). clock[at]: now, seconds on the caller's
// clock (a typed array: no boxed fraction).
export function createOutputFade(count, seconds = 0.15) {
  const fromQ = new Float64Array(count * 4), fromP = new Float64Array(count * 3);
  const lastQ = new Float64Array(count * 4), lastP = new Float64Array(count * 3), to = new Float64Array(4);
  for (let i = 0; i < count; i++) lastQ[i * 4 + 3] = fromQ[i * 4 + 3] = 1;
  // [start, k]: a double kept in a closure variable is boxed on every store.
  const num = new Float64Array(2);
  let keyed = false, a = null, b = null, c = null;
  const fade = {
    active: false,
    // The frame's source key (up to three values compared by identity); a
    // change after the first frame starts a fade from the kept output.
    // Returns whether one started.
    source(clock, at, keyA, keyB = null, keyC = null) {
      const changed = keyed && (keyA !== a || keyB !== b || keyC !== c);
      if (changed) {
        fromQ.set(lastQ);
        fromP.set(lastP);
        fade.active = true;
        num[0] = clock[at];
      }
      keyed = true; a = keyA; b = keyB; c = keyC;
      return changed;
    },
    // Eases `pose` (PoseBuffer) out of the held output while fading.
    apply(pose, clock, at, duration = seconds) {
      if (!fade.active) return;
      const w = Math.max(0, Math.min(1, (clock[at] - num[0]) / duration)), k = w * w * (3 - 2 * w);
      num[1] = k;
      if (w >= 1) { fade.active = false; return; }
      const q = pose.q, p = pose.p;
      for (let i = 0; i < count; i++) {
        const o = i * 4, v = i * 3;
        to[0] = fromQ[o]; to[1] = fromQ[o + 1]; to[2] = fromQ[o + 2]; to[3] = fromQ[o + 3];
        qSlerp(to, 0, q, o, num, 1);
        q[o] = to[0]; q[o + 1] = to[1]; q[o + 2] = to[2]; q[o + 3] = to[3];
        p[v] = fromP[v] + (p[v] - fromP[v]) * k;
        p[v + 1] = fromP[v + 1] + (p[v + 1] - fromP[v + 1]) * k;
        p[v + 2] = fromP[v + 2] + (p[v + 2] - fromP[v + 2]) * k;
      }
    },
    // The output shown this frame, held by the next change.
    keep(pose) {
      lastQ.set(pose.q);
      lastP.set(pose.p);
    },
    // A joint adjusted after keep (e.g. hand IK). Leave positions and
    // the other bones' original sample alone.
    keepRotation(pose, i) {
      const a = i * 4;
      for (let j = a; j < a + 4; j++) lastQ[j] = pose.q[j];
    },
    // No source yet (a new life, a clip ended by hand): no fade until the next key.
    reset() { keyed = false; a = b = c = null; fade.active = false; },
  };
  return fade;
}
