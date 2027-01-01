// Seconds on the simulation clock. An angler stays seated between casts.
export const CAST = { open: 1.09, release: .38, splash: .86, nibble: .71, window: .82,
  breach: .51, show: 1.02, toss: 2.57, recast: 3.37, retry: 1.28 };
// Bucket and open case, in metres beside the chair. Shift the case
// behind the seat first, so the catch still lands in front of the lens.
export const PAIL = { rim:.284, layouts:[
  { x:.802, z:-.121, boxX:.886, boxZ:.516 },
  { x:.802, z:-.121, boxX:.956, boxZ:-.693 },
  { x:.732, z:-.418, boxX:.728, boxZ:-.976 },
  { x:.677, z:-.655, boxX:.53, boxZ:-1.153 },
] };
export const FISH = ["금붕어", "블루길", "무지개송어"];
// Wind is the time spent cranking against slack line. Each run gives the
// same warning, then loads the rod for 0.84 s. A goldfish takes one tap.
export const FIGHT = [
  { wind: 0, runs: [] },
  { wind: 1.14, runs: [1.02] },
  { wind: 1.96, runs: [.92, 2.83] },
];
export const RUN = { warn: .31, pull: .84, snap: .68, timeout: 7.5, turn: .42 };
