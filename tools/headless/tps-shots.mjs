// Live shoulder views after landing on the requested TPS seed. --objective
// also moves the dev player to a clear viewpoint by the mission site.
//   node tools/headless/tps-shots.mjs --out path [--seed 79 --job mill --objective] [--light] [--dist dist]
import assert from "node:assert/strict";
import path from "node:path";
import { parseArgs } from "node:util";
import { openGame } from "./harness.mjs";
import { FIELD_SEED } from "./tps-controls.mjs";

const { values } = parseArgs({ options: {
  dist: { type: "string" }, out: { type: "string", default: "tps-shots" },
  seed: { type: "string", default: String(FIELD_SEED) }, job: { type: "string" },
  light: { type: "boolean" }, objective: { type: "boolean" },
} });
if (values.job && !/^[a-z][a-z0-9-]*$/.test(values.job)) throw new Error("Invalid mission name");
const game = await openGame({ dist: values.dist, width: values.light ? 1104 : 1920, height: values.light ? 708 : 1200 });

function objectiveView(secondary) {
  const { map, query } = __reedlineRaid;
  // The selected job is in the fort, its partner at the outer objective.
  const region = secondary ? "objective" : "fort";
  const site = map.landmarks.find(p => p.kind === "objective" && p.siteKind === region);
  if (!site) throw new Error("Missing mission site on the generated map");
  const to = { x: site.x, y: query.floorHeightAt(site.x, site.z) + 2.4, z: site.z };
  let best;
  for (const distance of [14, 10, 18, 8]) for (let i = 0; i < 16; i++) {
    const angle = Math.PI / 8 * i;
    const x = site.x + distance * Math.sin(angle), z = site.z + distance * Math.cos(angle);
    if (!query.canStand(x, z, .7)) continue;
    const y = query.floorHeightAt(x, z) + 1.5;
    const score = (reedline.blocked({ x, y, z }, to) ? -100 : 0) - Math.abs(distance - 14) - Math.abs(y - to.y);
    if (!best || score > best.score) best = { x, z, yaw: angle * 180 / Math.PI,
      pitch: Math.atan2(y - to.y, distance) * 180 / Math.PI, score, site };
  }
  if (!best) throw new Error("No standable point near " + site.name);
  reedline.enemy.freezeAll();
  reedline.player.teleport(best.x, best.z);
  return best;
}

try {
  if (values.light) await game.setGraphics();
  const seed = Number(values.seed);
  await game.openDeck({ seed, job: values.job, flags: "mainthread" });
  const field = await game.deploy();
  assert.equal(field.seed, seed);
  const prefix = [field.id, seed, values.job].filter(v => v != null).join("-");
  console.log(JSON.stringify({ requested: seed, field }));
  const capture = async (name, yaw, pitch) => {
    await game.evaluate(`reedline.turnCamera(${yaw}, ${pitch})`);
    await game.sleep(700);
    await game.screenshot(path.join(values.out, prefix + "-" + name + ".jpg"));
  };
  for (const [name, yaw, pitch] of [["n", 0, 4], ["e", 90, 4], ["s", 180, 4], ["w", 270, 4], ["down", 180, 20]])
    await capture(name, yaw, pitch);
  if (values.objective) for (const secondary of [false, true]) {
    const target = await game.evaluate(`(${objectiveView})(${secondary})`);
    console.log(JSON.stringify({ developerTeleport: target }));
    await capture(secondary ? "partner" : "objective", target.yaw, target.pitch);
  }
  assert.deepEqual(game.errors, []);
} finally { await game.close(); }
