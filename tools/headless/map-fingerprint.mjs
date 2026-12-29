// Map fingerprints: every map is built in the real game and summarised -
// colliders, loot, exits (hashed, mm precision), mesh/instance count, vertex
// count and summed mesh positions. A refactor of map code must leave them
// unchanged; a deliberate map change saves a new baseline.
//   node tools/headless/map-fingerprint.mjs          compare with the baseline
//   node tools/headless/map-fingerprint.mjs --save   write the baseline
// Baseline: tools/headless/map-fingerprints.json. Run after `npm run build`.
import fs from "node:fs";
import path from "node:path";
import { FIELD, FIELD_SEED } from "./tps-controls.mjs";
import { openGame } from "./harness.mjs";

const BASELINE = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1")), "map-fingerprints.json");
const FINGERPRINT = `(() => {
  const owner = window.__reedlineRaid, m = owner.map, rd = (v) => Math.round((v || 0) * 1000);
  let h = 0;
  const add = (s) => { for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; };
  add(JSON.stringify(m.colliders.map((c) => [c.kind, rd(c.x), rd(c.z), rd(c.w), rd(c.d), rd(c.height), rd(c.angle)])));
  add(JSON.stringify((m.loot || []).map((l) => [rd(l.x), rd(l.z), l.table])));
  add(JSON.stringify((m.exits || []).map((e) => [rd(e.x), rd(e.z)])));
  add(JSON.stringify((m.stations || []).map((s) => [s.id, rd(s.x), rd(s.z)])));
  let meshes = 0, vertices = 0, positions = 0;
  m.root.updateMatrixWorld(true);
  m.root.traverse((o) => {
    if (!o.isMesh) return;
    meshes++;
    vertices += o.geometry?.attributes?.position?.count || 0;
    positions += o.matrixWorld.elements[12] + o.matrixWorld.elements[14];
  });
  return { hash: h, colliders: m.colliders.length, meshes, vertices, positions: Math.round(positions) };
})()`;

const game = await openGame();
const prints = {};
try {
  await game.setGraphics();
  await game.openDeck({ seed: FIELD_SEED, flags: "manual-clock" });
  // Stop before the first gameplay tick. Dynamic actors and doors must
  // never turn a map comparison into a race against the browser.
  const field = await game.deploy({ waitForLanding: false });
  prints[FIELD] = { seed: field.seed, ...await game.evaluate(FINGERPRINT) };
  if (game.errors.length) throw new Error(game.errors.join("\n"));
} finally { await game.close(); }

if (process.argv.includes("--save")) {
  fs.writeFileSync(BASELINE, JSON.stringify(prints, null, 1) + "\n");
  console.log("map fingerprints saved:", Object.keys(prints).join(", "));
} else {
  const baseline = fs.existsSync(BASELINE) ? JSON.parse(fs.readFileSync(BASELINE, "utf8")) : {};
  let changed = 0;
  for (const [id, print] of Object.entries(prints)) {
    const same = JSON.stringify(print) === JSON.stringify(baseline[id]);
    if (!same) changed++;
    console.log(`${same ? "same" : "CHANGED"} ${id}`, same ? "" : JSON.stringify({ now: print, baseline: baseline[id] }));
  }
  console.log(changed ? `${changed} map(s) differ from the baseline (--save if intended)` : "all maps match the baseline");
  process.exitCode = changed ? 1 : 0;
}
