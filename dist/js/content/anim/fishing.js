// The cast has a fixed release pose. Flight time varies with the selected
// distance, and the splash, sight of the float and plop share f.splash.
export const CAST = { open:1.04, release:.415, near:2.42, far:8.8,
  breach:.51, show:1.02, toss:2.57, recast:3.37, retry:1.28, impact:.139, seat:.241, pole:.65, recover:2.234, right:2.59 };
// Bucket and open case, in metres beside the chair. Shift the case
// behind the seat first, so the catch still lands in front of the lens.
export const PAIL = { rim:.284, layouts:[
  { x:.802, z:-.121, boxX:.886, boxZ:.516 },
  { x:.802, z:-.121, boxX:.956, boxZ:-.693 },
  { x:.732, z:-.418, boxX:.728, boxZ:-.976 },
  { x:.677, z:-.655, boxX:.53, boxZ:-1.153 },
] };
export const FISH = ["금붕어", "블루길", "무지개송어"];
// Wait for the bite, strike once, then wind as fast as you like.
// Start and end of the band are seconds on the same clock as the cursor.
export const STRIKE = { start:.55, end:1.29, duration:1.64, ready:.3 };
export const FIGHT = [
  { turns:8,  seconds:5, runs:[.83] },
  { turns:10, seconds:5.6, runs:[.72,2.74] },
  { turns:12, seconds:6, runs:[.66,2.33,4.15] },
];
export const RUN = { warn:.24, pull:.46 };
export const canHook = age => age>=STRIKE.start && age<=STRIKE.end;
export const biting = f => f.cast>=f.bite && !f.flee && f.pull<0 && f.hook<0;
export const timeLeft = f => Math.max(0,1-(f.cast-f.hook)/FIGHT[f.kind].seconds);

// A surge animates the line and angler. It never penalises a press.
export function fishRun(f) {
  if (f.hook < 0) return -1;
  const list = FIGHT[f.kind].runs;
  const age = f.cast-f.hook;
  for (let i=0; i<list.length; i++) {
    const at = list[i]*f.tempo;
    if (age >= at-RUN.warn && age < at+RUN.pull+.24) return i;
  }
  return -1;
}
export function fishRushAge(f, i) {
  return i < 0 ? -1 : f.cast-f.hook-FIGHT[f.kind].runs[i]*f.tempo;
}
