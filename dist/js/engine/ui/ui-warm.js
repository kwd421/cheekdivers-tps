// UI shown only now and then (a cast's cut-in, a speech bubble) costs the
// browser a shader compile the first time each kind of shape is drawn: one
// 20-150 ms frame mid-fight (780M, 2026-11-24). Such UI names what it will
// draw with defineUiWarm(run); the loading flow calls warmUi(shield) with the
// first frame drawn and the loading screen still up, and lifts the screen
// only once those pictures have been on it for a few paints (drawn as the
// screen lifts, the compile lands in the opening instead). The browser
// leaves out what the loading screen covers, so for these paints the screen
// (shield) lets 2% through and each picture is drawn where and as it is
// shown in play: one drawn faintly over the screen took other compositor
// pipelines than the one in play (the head bubble's drop shadow, 38 ms on
// the first raid frame, RX 7900 GRE, Chrome 158, 2026-12-06).
import { nextPaint } from "../lib/page-waits.js";

const warms = new Set();
const PAINTS = 3;
// Steady: STEADY frames in a row, each under STEADY_GAP_MS (the hitch
// recorder's slow frame) or 1.5 frame periods (the shortest gap seen: a 30 Hz
// screen's 33 ms is steady), waited for at most SETTLE_MS.
const STEADY = 3, STEADY_GAP_MS = 25, STEADY_PERIODS = 1.5, SETTLE_MS = 2000;

/** run(): draw it now, as in play; it may return what to undo once painted.
 * Returns the cancel (a UI disposed unwarmed). */
export function defineUiWarm(run) {
  warms.add(run);
  return () => warms.delete(run);
}

/** Draws every pending warm under shield (the loading screen element), then
 * resolves once the browser draws steady frames: what the warm paints and
 * the first draw handed it (rasters, compositor pipelines, 100 ms and more
 * on the GPU process) can still run a few paints later, and with the screen
 * already lifting they held the first raid frame 130 ms (RX 7900 GRE,
 * Chrome 158, 2026-12-06). */
export async function warmUi(shield = null) {
  const after = [], opacity = shield?.style.opacity;
  if (warms.size && shield) shield.style.opacity = "0.98";
  try {
    for (const run of [...warms]) {
      warms.delete(run);
      after.push(run());
    }
    for (let i = 0; i < PAINTS; i++) await nextPaint();
  } finally {
    if (shield) shield.style.opacity = opacity;
    for (const undo of after) if (typeof undo === "function") undo();
  }
  let last = await nextPaint(), steady = 0, period = Infinity;
  for (const until = last + SETTLE_MS; steady < STEADY && last < until;) {
    const now = await nextPaint(), gap = now - last;
    period = Math.min(period, gap);
    steady = gap < Math.max(STEADY_GAP_MS, period * STEADY_PERIODS) ? steady + 1 : 0;
    last = now;
  }
}
