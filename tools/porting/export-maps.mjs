// Engine-neutral, reproducible snapshots for porting and cross-engine validation.
//   node tools/porting/export-maps.mjs --field 3 --out field-3.json [--check]
import fs from "node:fs";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { TPS_CAMERA } from "../../dist/js/content/camera/tps.js";
import { rulesOf } from "../../dist/js/content/games/rules-of.js";
import { hd2FieldDocument } from "../../dist/js/content/maps/mapgen/hd2-field.js";
import { fieldFromDocument, walkGrid } from "../../dist/js/content/maps/mapgen/field-kit.js";
import { patrolGround, requiredRoutes } from "../../dist/js/content/maps/mapgen/field-checks.js";
import { outdoorLayout } from "../../dist/js/rules/world/outdoor-document.js";
import { gridHeight, gridSize } from "../../dist/js/engine/world/height-grid.js";

function fieldJSON(value) {
  return JSON.stringify(value, (key, v) => {
    if (v === null || typeof v === "boolean" || typeof v === "string" || Number.isFinite(v) ||
        Array.isArray(v) || (typeof v === "object" && Object.getPrototypeOf(v) === Object.prototype)) return v;
    throw new Error("Unserializable field value at " + key);
  });
}

export function fieldSnapshot(seed, source = hd2FieldDocument(seed)) {
  const map = JSON.parse(fieldJSON(source));
  delete map.generator.ms; // Wall clock time, never a generator input.
  const { landmarks, exits } = outdoorLayout(map);
  const xz = ({ x, z }) => [x, z], start = xz(map.spawn), ends = exits.map(xz);
  const panel = map.mission?.objective, target = panel ?? landmarks.find(p => p.kind === "objective");
  const field = fieldFromDocument(map), grid = walkGrid(field);
  const floor = patrolGround({ field, starts: [start], goals: landmarks.map(xz), exits: ends, panel: panel ?? map.spawn }, grid);
  if (!floor || !isDeepStrictEqual(floor.walk, map.patrolWaves.walk)) throw new Error("Field walk mask changed on readback");
  const { width, depth, terrain: { heights } } = map;
  const routes = requiredRoutes(grid, start, xz(target), ends).map(points => {
    if (!points.length) throw new Error("Disconnected field route");
    return points.map(([x, z]) => [x, gridHeight(heights, width, depth, x, z), z]);
  });
  const { extraction, fixedHour, patrolWaves } = rulesOf(map);
  return { version: 1, requestedSeed: seed, map,
    coordinates: { units: "m", up: "+Y", handedness: "right", rotation: "rad", fov: "deg",
      originXZ: [-width / 2, -depth / 2], ...gridSize(width, depth, heights.step) },
    resolved: { landmarks, exits, extraction, fixedHour, camera: TPS_CAMERA, normal: patrolWaves.normal, routes } };
}

function exportField(seed, file, check) {
  if (!Number.isSafeInteger(seed) || !file) throw new Error("Use --field <integer seed> --out <path.json> [--check]");
  const snapshot = fieldSnapshot(seed);
  const body = fieldJSON(snapshot) + "\n";
  if (check) {
    if (!isDeepStrictEqual(JSON.parse(body), JSON.parse(fs.readFileSync(file, "utf8")))) throw new Error("Field differs from " + file);
  } else {
    fs.writeFileSync(file, body);
  }
  console.log(JSON.stringify({ file, checked: check, requestedSeed: seed, seed: snapshot.map.generator.seed,
    sites: snapshot.resolved.landmarks.length, steps: snapshot.resolved.routes.map(r => r.length - 1) }));
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const { values: { field, out, check } } = parseArgs({ options: {
    field: { type: "string" }, out: { type: "string" }, check: { type: "boolean", default: false },
  } });
  exportField(field?.trim() ? Number(field) : NaN, out, check);
}
