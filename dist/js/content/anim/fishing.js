// The cast has a fixed release pose. Flight time varies with the selected
// distance, and the splash, sight of the float and plop share f.splash.
export const CAST = { open:1.04, release:.415, near:2.42, far:8.8, window:.92,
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
// A turn is one physical pump, released between taps. The same run clock
// drives the shoulder, shadow, line colour, sound, HUD and the host.
export const FIGHT = [
  { turns:4,  runs:[],            drag:.125 },
  { turns:7,  runs:[1.13],        drag:.157 },
  { turns:10, runs:[.96, 2.98], drag:.184 },
];
export const RUN = { warn:.33, pull:.77, timeout:11, recover:.45, cadence:.115 };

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
