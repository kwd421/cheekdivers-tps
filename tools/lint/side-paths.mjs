// node tools/lint/side-paths.mjs
// Catches systems bolted on beside the shared ones (docs/agents/rules.md "옆길 금지"):
//   1. a map id written in game code (a per-map branch) beyond the counts
//      below: new maps go in data (content/base-pack.js maps, the map's
//      own document), not `if (map.id === "...")`;
//   2. `sounds.onEmit =` outside rules/ai/system.js: AI listeners hear through
//      SoundField.receive, not a second hook;
//   3. a map document kind added to rules/editor/map-document.js without listing it
//      here (a new kind is a new system: say so first, then add it).
// The counts only go down: when a branch is removed, lower its number.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../dist/js");
// Base pack is a data-only record table; map keys are content, not branches.
const SKIP = /^content\/(base-pack\.js$|maps\/|campaign\/)|^tools\/|^view\/world\/|^rules\/world\//;
const MAP_IDS = /["'](sawmill|railyard|clinic|harbor|basement-map1|butter-house|bunker)["']/g;
const MAP_ID_COUNTS = {
  "rules/game/world-query.js": 1, "rules/inventory/loot.js": 1,
  "view/game/frame-loop.js": 2,
};
const KINDS = ["room", "wall", "door", "prop", "crate", "enemySpawn", "exit", "hint", "hazard",
  "building", "modelProp", "row", "block", "loot", "note", "figure", "road", "clearing", "bridge", "landmark", "river", "pad"];

const problems = [];
(function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name), rel = path.relative(root, full).replaceAll("\\", "/");
    if (entry.isDirectory()) { if (!SKIP.test(rel + "/")) walk(full); continue; }
    if (!rel.endsWith(".js") || SKIP.test(rel)) continue;
    const text = fs.readFileSync(full, "utf8");
    const ids = text.match(MAP_IDS)?.length || 0;
    if (ids > (MAP_ID_COUNTS[rel] || 0))
      problems.push(`${rel}: ${ids} map id literal(s), allowed ${MAP_ID_COUNTS[rel] || 0} — put the map in data, not a branch`);
    if (rel !== "rules/ai/system.js" && /\bsounds\.onEmit\s*=/.test(text))
      problems.push(`${rel}: sounds.onEmit hook — hear through SoundField.receive (rules/ai/system.js)`);
  }
})(root);
const kinds = fs.readFileSync(path.join(root, "rules/editor/map-document.js"), "utf8").match(/const kinds = new Set\(\[([^\]]*)\]\)/)?.[1]
  .match(/'[^']+'/g).map((k) => k.slice(1, -1));
if (kinds?.join() !== KINDS.join())
  problems.push(`rules/editor/map-document.js kinds [${kinds}] != [${KINDS}] — a new kind is a new system: ask first, then list it in side-paths.mjs`);
for (const p of problems) console.log(p);
console.log(problems.length ? `${problems.length} side path(s)` : "no side paths");
process.exit(problems.length ? 1 : 0);
