// Passage doors (rules/game/linked-doors.js): F at a linked door or an
// extract door (털부락 촌장집 = 귀환, 사용자 2026-11-13). Chased → refused,
// same as the forge door; not chased → the raid ends as an extraction, at
// once (no countdown), through MissionRuntime.extract.
import test from "node:test";
import assert from "node:assert/strict";
import { linkedDoorMethods, passageDoor, PASSAGE } from "../../dist/js/rules/game/linked-doors.js";

const record = (x, z) => ({ x, z, angle: 0 });
function runtime({ chased = false } = {}) {
  const home = { spec: { extract: true }, entryRecord: record(0, 0) };
  const rt = Object.assign(Object.create(linkedDoorMethods), {
    passage: null,
    extracted: 0,
    map: {},
    query: { doors: [home], findStandable: (x, z) => ({ x, y: 0, z }) },
    ai: { pursuing: () => chased, interior: null },
    mission: { extract() { rt.extracted++; } },
    player: { position: { x: 0, y: 0, z: -1.4 }, cancelPath() {}, place() {}, dead: false },
    input: { active: true },
    view: {},
  });
  return { rt, home };
}
const run = (rt, seconds) => { for (let t = 0; t < seconds; t += 0.05) rt.updatePassage(0.05); };

test("an extract door is a passage door that never swings", () => {
  assert.equal(passageDoor({ extract: true }), true);
  assert.equal(passageDoor({ link: "forge" }), true);
  assert.equal(passageDoor({}), false);
});

test("F at an extract door ends the raid as an extraction, without a countdown", () => {
  const { rt, home } = runtime();
  rt.beginPassage(home);
  assert.ok(rt.passage, "the iris starts");
  run(rt, PASSAGE.close + 0.06);
  assert.equal(rt.extracted, 1);
  run(rt, PASSAGE.open + 0.1);
  assert.equal(rt.extracted, 1, "once");
});

test("while chased the extract door is refused, as the forge door is", () => {
  const { rt, home } = runtime({ chased: true });
  rt.beginPassage(home);
  assert.equal(rt.passage, null);
  run(rt, 1);
  assert.equal(rt.extracted, 0);
});

test("a chase that starts during the iris still refuses at the switch", () => {
  let chased = false;
  const { rt, home } = runtime();
  rt.ai.pursuing = () => chased;
  rt.beginPassage(home);
  chased = true;
  run(rt, PASSAGE.close + PASSAGE.open + 0.1);
  assert.equal(rt.extracted, 0);
  assert.equal(rt.passage, null);
  assert.equal(rt.input.active, true);
});
