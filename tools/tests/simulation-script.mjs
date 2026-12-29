import { constant } from "../../dist/js/engine/world/recipes.js";
import { WorldQueryRules } from "../../dist/js/rules/game/world-query-rules.js";
import { simulationMap } from "../../dist/js/rules/simulation/worker-protocol.js";
import { serializeWorld } from "../../dist/js/rules/simulation/world-data.js";
import { createKitSession } from "../../dist/js/rules/simulation/kit-session.js";
import { loadoutWith } from "./lib/field-raid.mjs";

// Use a live TPS loadout and a small serialized world, so the worker sees
// the exact packet the host sent, including IDs and collision data.
export function replayScene() {
  const scene = { id:"shoulder-random", width:96, depth:96, spawn:{ x:0, z:0 }, height:constant(0),
    patrols: [{ role:"scav", points:[[15,-21],[15,-18]] }], exits:[], loot:[] };
  const query = new WorldQueryRules(scene);
  query.addCollider({ x:10,z:-10,w:8,d:1,minY:0,maxY:2,kind:"wall" });
  const { header,buffers } = serializeWorld(query, scene);
  const session = structuredClone(createKitSession(scene.id, loadoutWith("carbine")).snapshot());
  return { map:simulationMap(scene), world:{header,buffers}, session, seed:3 };
}

// The same world-space input record is injected into the real browser adapter
// and createSimulation in Node. No camera or scene is needed to produce it.
export function scriptInput(sim, frame) {
  const input = sim.commands[0], p = sim.player.position;
  input.active = true;
  input.keys.clear(); input.pressed.clear(); input.buttons.clear(); input.clicks.length = 0;
  input.pointer = { inside: true, x: 960, y: 540 };
  input.movement = { yaw: 0 };
  if (frame < 120) input.keys.add("KeyW");
  else if (frame < 240) input.keys.add("KeyD");
  else if (frame < 360) input.keys.add("KeyS");
  else if (frame < 480) input.keys.add("KeyA");
  if (frame >= 60 && frame < 180 || frame >= 360 && frame < 420) input.buttons.add(2);
  if (frame >= 90 && frame < 210 && frame % 12 === 0) {
    input.buttons.add(0); input.clicks.push({ button: 0 }); input.singleFire = true;
  }
  if (frame === 220 || frame === 430) input.pressed.add("KeyR");
  if (frame === 250 || frame === 350) input.pressed.add("KeyC");
  if (frame === 380 || frame === 510) input.pressed.add("Space");
  const x = sim.map.spawn.x + Math.sin(frame / 90) * 10, z = sim.map.spawn.z - 15;
  input.aim = { x, y: p.y + .77, z, hit: true };
  input.aimBeam = { perspective: false, origin: { x, y: p.y + 30, z },
    direction: { x: 0, y: -1, z: 0 }, dx: { x: .02, y: 0, z: 0 }, dy: { x: 0, y: 0, z: .02 } };
  input.frame = { pointer: input.pointer };
}
