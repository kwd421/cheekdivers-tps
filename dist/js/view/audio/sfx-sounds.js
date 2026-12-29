import { SFX as samples, SFX_LIMITS, SFX_VARIANTS } from "../../content/audio/sfx-sounds.js";
import { createSampleBank } from "../../engine/audio/sample-bank.js";
import { VEHICLE_SOUNDS } from "../../content/audio/vehicle-sounds.js";
import { ACTOR_HUMS } from "../../content/audio/actor-hums.js";

const loops = new Set(["workChannel", "workGenerator", "workSpindle", "workTeeth", "diveWind"]);
for (const { engine, music } of Object.values(VEHICLE_SOUNDS)) {
  if (engine) loops.add(engine.idle).add(engine.low).add(engine.high);
  if (engine?.scrub) loops.add(engine.scrub);
  if (music) loops.add(music.sample);
}
for (const { sample, rolling } of Object.values(ACTOR_HUMS)) {
  loops.add(sample);
  if (rolling) loops.add(rolling.sample);
}
export const SFX = createSampleBank(samples, loops, SFX_LIMITS, SFX_VARIANTS);
// This bank belongs to the persistent inventory context. Opening a menu
// should never decode the world's loops and impacts a second time.
export const INVENTORY_SFX = createSampleBank({ grab: samples.grab });
