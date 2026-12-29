// esbuild-parsed boundary check; limits are listed in architecture-boundaries.rules.mjs.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { scan, scanLedger, scanEngine, folderLayer } from "./architecture-boundaries.rules.mjs";
import { fixtures, ledgerFixtures, engineFixtures, mutations } from "./architecture-boundaries.fixtures.mjs";
import { FILE_LAYERS, FOLDER_LAYERS } from "./architecture-boundaries.ledger.mjs";

const ROOTS = [
  "rules/simulation/create-simulation.js",
  "rules/game/traversal-runtime.js",
  "rules/game/traversal-controls.js",
  "rules/editor/map-document.js",
  "engine/core/sim-clock.js",
  "content/actors/butter-profile.js",
  "content/actors/courier-appearance-inputs.js",
  "content/actors/courier-inputs.js",
  "content/actors/scarecrow-profile.js",
  "content/actors/weapon-builder-rules.js",
  "view/actors/weapon-model-rules.js",
  "view/game/ambient-field-rules.js",
  "view/game/grave-rules.js",
  "view/game/indoor-lighting-rules.js",
  "rules/game/player-vision-rules.js",
  "rules/game/visibility-rules.js",
  "view/game/vision-floor-rules.js",
  "engine/world/landscape-rules.js",
  "engine/world/geometry/primitive-rules.js",
  "content/maps/geometry/props-rules.js",
  "content/maps/ground-cover-rules.js",
  "view/world/map-animation-rules.js",
  "rules/world/spawn-spots-rules.js",
  "rules/inventory/raid-inventory.js",
  "rules/campaign/mission-runtime.js",
  "rules/ai/enemy.js",
  "rules/ai/system.js",
  "rules/ai/combat-advance.js",
  "rules/ai/enemy/decision.js",
  "rules/ai/enemy/crowd-yield.js",
  "rules/combat/combat-system.js",
  "rules/combat/combat-actions.js",
  "rules/combat/enemy-fire.js",
  "rules/combat/enemy-fire-shot.js",
  "rules/combat/cover.js",
  "rules/combat/holtzman.js",
  "rules/combat/cardboard-box.js",
  "rules/combat/player-death.js",
  "rules/combat/grenades.js",
  "rules/combat/fire.js",

  "rules/game/world-query-rules.js",
  "rules/game/sight-rules.js",
  "engine/game/navigation.js",
  "engine/game/navigation-field.js",
  "engine/game/path-search-nodes.js",
  "engine/game/navigation-changes.js",
  "rules/game/interaction-target.js",
  "rules/game/vehicle-drive.js",
  "rules/ai/route-follower.js",
  "rules/ai/scheduling.js",
  "content/actors/courier-hit-volumes.js",
  "rules/combat/weapon-equipment.js",
  "rules/actors/player-controller.js",
  "rules/actors/character.js",
  "rules/actors/dodge-roll.js",
  "view/game/gameplay-camera-scale.js",
  "rules/combat/aim-rig.js",
  "engine/lib/geometry/screen-coordinates.js",

  "rules/campaign/mission-rules.js",
  "rules/simulation/grenade-rules.js",
  "rules/simulation/burn.js",
  "rules/simulation/character-motion.js",
  "rules/simulation/enemy-melee.js",
  "rules/simulation/melee.js",
  "rules/simulation/player-stamina.js",
  "rules/simulation/roll.js",
  "content/pack-selection.js",
  "rules/combat/shot-resolution.js",
  "rules/combat/projectile-flight.js",
  "engine/body-shapes.js",
  "engine/lib/math/vec3.js",
  "engine/lib/math/mat4.js",
  "rules/simulation/enemy-death.js",
  "engine/contracts/shot-space.js",
  "rules/combat/shot-space.js",
  "rules/simulation/weapon-cycle.js",
  "tools/simulation/flat-space.js",
  "engine/contracts/space.js",
  "rules/combat/damage.js",
  "rules/inventory/session.js",
  "engine/platform/memory-storage.js",
  "engine/contracts/storage.js",
  "rules/simulation/player-damage.js",
  "rules/simulation/enemy-damage.js",
  "engine/contracts/hit.js",
  "engine/physics.js",
  "engine/contracts/physics.js",
  "engine/contracts/hit-pose.js",
  "rules/inventory/items.js",
  "content/ai/archetypes.js",
  "rules/ai/enemy-state.js",
  "rules/ai/enemy/perception.js",
  "rules/ai/threat-response.js",
  "rules/ai/source-notice.js",
  "rules/ai/sound-field.js",
  "rules/ai/damage-notice.js",
  "rules/ai/bullet-notice.js",
  "rules/simulation/hit-pose-source.js",
  "engine/lib/mixin.js",
  "rules/simulation/weapon-rules.js",
  "rules/simulation/world-data.js",
  "rules/simulation/world-load.js",
  "content/maps/world-recipes.js",
  "rules/combat/ammunition.js",
  "rules/combat/weapon-handling.js",
  "content/pack.js",
  "engine/lib/geometry/ballistic-pass.js"
];
const ALLOWED = {};
const IMPORT_ALLOWED = {
  // E8: keep Jolt behind PhysicsWorld; remove when that adapter is replaced.
  "engine/physics.js": ["jolt-physics/wasm-compat"],
};
// V06-V13 rule halves split out of the mixed game/ and actors/ folders (ledger layer 게임).
const SPLIT_RULE = "V06-V13 game rule file in a mixed folder; no Three/DOM imports.";
const LAYER_ALLOWED = {
  "content/maps/mapgen/field-climate.js": "Camera coverage and climate values shared by TPS maps and the field rules.",
  "rules/game/map-lessons.js": "W6a map-authored lifecycle rules.",
  "rules/game/map-switches.js": "Map switches owned by the simulation (worker too); no Three/DOM imports.",
  "rules/game/raid-physics.js": "The raid's one physics world, owned by the simulation (worker too); no Three/DOM imports.",
  "content/actors/simulation-body.js": "W6a authored numeric actor bodies.",
  "content/actors/clip-durations.js": "W6a baked clip timing data.",
  "content/actors/grey-models.js": "Grey placeholder model registry and body records (numeric); no Three/DOM imports.",
  "content/actors/grey-machine.js": "Machine faction grey model data (plain numbers).",
  "content/actors/grey-swarm.js": "Swarm faction grey model data (plain numbers).",
  "content/actors/grey-psionic.js": "Psionic faction grey model data (plain numbers).",
  "rules/game/sight.js": "W6a numeric sight queries, no view imports.",
  "rules/editor/map-kinds.js": "Map document element kinds table (data); no Three/DOM imports.",
  "engine/world/height-grid.js": "Height grid sampling and brush (numeric); no Three/DOM imports.",
  "content/maps/world-recipes.js": "W5 terrain recipe book for loaded world data; no Three/DOM imports.",
  "engine/world/recipes.js": "W5 rebuildable world functions and their plain data; no imports.",
  "content/maps/map-field-rules.js": "W5 field terrain recipes (numeric); no Three/DOM imports.",
  "content/maps/geometry/landscape-rules.js": "Drawn stone numbers and its collider hull (numeric); no Three/DOM imports.",
  "content/world/collider-hulls.js": "Hull kinds of the raid's physics world (numeric); no Three/DOM imports.",
  "content/world/prop-hulls.js": "Generated GLB prop hull points (numeric); no imports.",
  "content/maps/bridge-rules.js": "W5 bridge deck height recipes (numeric); no Three/DOM imports.",
  "engine/world/paint-grid.js": "Painted ground grid reading and brush (numeric); no Three/DOM imports.",
  "rules/game/traversal-runtime.js": "V34 game execution; presentation injected, no Three/DOM imports.",
  "rules/game/traversal-controls.js": "V34 numeric control rules; no Three/DOM imports.",
  "rules/game/linked-doors.js": "V34 linked doors, loading interiors and map notes; presentation injected, no Three/DOM imports.",
  "engine/core/sim-clock.js": "V34 value clock; no Three/DOM imports.",
  "content/actors/butter-profile.js": "V28-V33 numeric game rules; no Three/DOM imports.",
  "content/actors/courier-appearance-inputs.js": "V28-V33 numeric game rules; no Three/DOM imports.",
  "content/actors/courier-inputs.js": "V28-V33 numeric game rules; no Three/DOM imports.",
  "content/actors/scarecrow-profile.js": "V28-V33 numeric game rules; no Three/DOM imports.",
  "content/actors/weapon-builder-rules.js": "V28-V33 numeric game rules; no Three/DOM imports.",
  "view/actors/weapon-model-rules.js": "V28-V33 numeric game rules; no Three/DOM imports.",
  "view/game/ambient-field-rules.js": "V28-V33 numeric game rules; no Three/DOM imports.",
  "view/game/grave-rules.js": "V28-V33 numeric game rules; no Three/DOM imports.",
  "view/game/indoor-lighting-rules.js": "V28-V33 numeric game rules; no Three/DOM imports.",
  "rules/game/player-vision-rules.js": "V28-V33 numeric game rules; no Three/DOM imports.",
  "rules/game/visibility-rules.js": "V28-V33 numeric game rules; no Three/DOM imports.",
  "view/game/vision-floor-rules.js": "V28-V33 numeric game rules; no Three/DOM imports.",
  "engine/world/landscape-rules.js": "V28-V33 numeric game rules; no Three/DOM imports.",
  "engine/world/geometry/primitive-rules.js": "V28-V33 numeric game rules; no Three/DOM imports.",
  "content/maps/geometry/props-rules.js": "V28-V33 numeric game rules; no Three/DOM imports.",
  "content/maps/ground-cover-rules.js": "V28-V33 numeric game rules; no Three/DOM imports.",
  "view/world/map-animation-rules.js": "V28-V33 numeric game rules; no Three/DOM imports.",
  "rules/editor/map-document.js": "Map validation; no Three/DOM imports.",
  "rules/world/spawn-spots-rules.js": "V28-V33 numeric game rules; no Three/DOM imports.",
  "rules/settings/settings.js": "Game settings and bindings; no Three/DOM imports.",
  "content/settings/settings.js": "Game settings defaults; no Three/DOM imports.",
  "engine/core/settings.js": "Game settings and key labels used by mission rules; no Three/DOM imports.",
  "engine/platform/memory-storage.js": "Environment-free injected storage used by proof-path; permanent contract example (E8 review).",
  "rules/game/world-query-rules.js": SPLIT_RULE,
  "engine/world/world-query-rules.js": SPLIT_RULE,
  "content/game/world-query-rules.js": SPLIT_RULE,
  "rules/game/sight-rules.js": SPLIT_RULE,
  "engine/game/navigation.js": SPLIT_RULE,
  "engine/game/navigation-field.js": SPLIT_RULE,
  "engine/game/path-search-nodes.js": SPLIT_RULE,
  "engine/game/navigation-changes.js": SPLIT_RULE,
  "rules/game/interaction-target.js": SPLIT_RULE,
  "rules/game/vehicle-drive.js": SPLIT_RULE,
  "rules/game/vehicle-body.js": SPLIT_RULE,
  "rules/game/vehicle-runtime.js": "TraversalRuntime vehicle mixin: game rules, no Three/DOM imports.",
  "rules/game/vehicle-boarding.js": "TraversalRuntime vehicle mixin (getting in and out): game rules, no Three/DOM imports.",
  "rules/game/vehicle-touch.js": "TraversalRuntime vehicle mixin (box against characters): game rules, no Three/DOM imports.",
  "rules/game/vehicle-noise.js": "TraversalRuntime vehicle mixin (noise the AI hears): game rules, no imports.",
  "rules/game/vehicle-events.js": "Vehicle events to their listener: game rules, no imports.",
  "content/world/vehicles.js": "Vehicle data (numbers only, no imports): a support call brings one (rules/combat/support-cover.js).",
  "content/actors/courier-hit-volumes.js": SPLIT_RULE,
  "rules/actors/player-controller.js": SPLIT_RULE,
  "rules/actors/character.js": SPLIT_RULE,
  "rules/actors/character-actor.js": SPLIT_RULE,
  "rules/actors/dodge-roll.js": SPLIT_RULE,
  "view/game/gameplay-camera-scale.js": SPLIT_RULE,
  "engine/core/tags.js": "Pure tag helpers imported by world-query-rules; no Three/DOM imports.",
  "engine/game/input-buffer.js": "Pure input buffer imported by player-controller; no Three/DOM imports.",
  "rules/game/move-command.js": "Pure move command imported by player-controller; no Three/DOM imports.",
};
// Audited against every combat/, ai/ and inventory/ file; see status section 28.
// These include import-pure method groups and mixed rule/presentation modules.
const FORBIDDEN_FILES = [
  "view/actors/butter-appearance.js",
  "view/actors/butter-pouch.js",
  "view/actors/courier-appearance.js",
  "view/actors/courier-pose.js",
  "view/actors/courier.js",
  "view/actors/scarecrow-appearance.js",
  "view/actors/weapon-builders.js",
  "view/actors/weapon-model-parts.js",
  "view/actors/weapon-models.js",
  "view/actors/wearables.js",
  "view/game/ambient-field.js",
  "view/game/graves.js",
  "view/game/indoor-lighting.js",
  "view/game/occlusion-stencil.js",
  "view/game/player-body-depth.js",
  "view/game/player-occlusion-reveal.js",
  "view/game/player-vision.js",
  "view/game/visibility.js",
  "view/game/vision-depth-shader.js",
  "game/vision-depth.js",
  "view/game/vision-floor.js",
  "view/game/vision-mask.js",
  "view/world/geometry.js",
  "view/world/geometry/ground-items.js",
  "content/maps/geometry/landscape.js",
  "engine/world/geometry/primitives.js",
  "view/world/geometry/props.js",
  "view/world/geometry/structures.js",
  "view/world/ground-cover.js",
  "view/world/map-animations.js",
  "engine/world/materials.js",
  "view/ai/enemy-view.js",
  "view/ai/system-view.js",
  "view/combat/combat-view.js",
  "view/combat/enemy-fire-view.js",
  "view/combat/cover-view.js",
  "view/combat/holtzman-view.js",
  "view/combat/cardboard-box-view.js",
  "view/combat/player-death-view.js",
  "view/combat/grenades-view.js",
  "view/combat/fire-view.js",
  "ui/combat/aim-rig-draw.js",
  "view/combat/aim-warning.js",
  "ui/combat/combat-feedback-draw.js",
  "ui/combat/combat-hits-draw.js",
  "ui/combat/combat-feedback.js",
  "ui/combat/combat-hud.js",
  "view/combat/damage-presentation.js",
  "ui/combat/hud-ink.js",
  "view/combat/melee-cues.js",
  "view/combat/tracer-effects.js",
  "view/combat/weapon-equipment-view.js",
  "view/combat/aim-rig-view.js",
  "view/ai/system-cues.js",
  "ui/inventory/icons.js",

];
// 866ca5e: recomputed SCCs are empty. Entries require files, all directed
// internal edges, reason and removal card; fixtures exercise nonempty lists.
const KNOWN_CYCLES = [];
const config = { roots: ROOTS, allowed: ALLOWED, importAllowed: IMPORT_ALLOWED,
  layerAllowed: LAYER_ALLOWED, forbiddenFiles: FORBIDDEN_FILES, knownCycles: KNOWN_CYCLES };

// Run fixtures first so existing product violations do not hide checker coverage.
// Generic fixtures replace layerAllowed with their own adapter lists. Keep the
// world authoring root in the real graph scan, outside those blank fixtures.
const fixtureConfig = { ...config,
  roots: ROOTS.filter(root => root !== "content/world/prefab-layouts.js"),
  layerAllowed: Object.fromEntries(Object.entries(LAYER_ALLOWED).filter(([root]) => root !== "content/world/prefab-layouts.js")) };
await fixtures(scan, fixtureConfig);
await mutations(fixtureConfig);
ledgerFixtures(scanLedger);
engineFixtures(scanEngine);
const base = fileURLToPath(new URL((process.env.REEDLINE_JS || "../../dist/js") + "/", import.meta.url));
function listFiles(directory = "") {
  return fs.readdirSync(path.join(base, directory), { withFileTypes: true }).flatMap(entry => {
    const relative = path.posix.normalize(path.posix.join(directory, entry.name));
    return entry.isDirectory() ? listFiles(relative) : relative.endsWith(".js") ? [relative] : [];
  });
}
const files = listFiles().sort();
const ledgerResult = scanLedger(base, { files, ledger: FILE_LAYERS, folders: FOLDER_LAYERS });
const engineResult = scanEngine(base, { files });
const unregistered = files.filter(file => !FILE_LAYERS[file] && !folderLayer(FOLDER_LAYERS, file));
const undecided = files.filter(file => FILE_LAYERS[file]?.layer === "미정");
const result = scan(base, config);
console.log("architecture-boundaries graph", result.graph.size, "files; cycles", JSON.stringify(result.cycles));
console.log("architecture-boundaries ledger total", files.length, "files; unregistered", unregistered.length,
  "undecided", undecided.length, JSON.stringify(undecided));
assert.deepEqual(result.violations, [], result.violations.join("\n"));
assert.deepEqual(ledgerResult.violations, [], ledgerResult.violations.join("\n"));
assert.deepEqual(engineResult.violations, [], engineResult.violations.join("\n"));
console.log("architecture-boundaries engine", files.filter(file => file.startsWith("engine/")).length,
  "files import only engine/");
console.log("architecture-boundaries ok", result.graph.size, "files", result.usedExceptions.size, "exception");
