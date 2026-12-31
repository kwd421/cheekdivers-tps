import { SFX as samples, SFX_LIMITS, SFX_VARIANTS } from "../../content/audio/sfx-sounds.js";
import { createSampleBank } from "../../engine/audio/sample-bank.js";
import { VEHICLE_SOUNDS } from "../../content/audio/vehicle-sounds.js";
import { MACHINE_LOOPS } from "../../content/audio/cue-sounds.js";
import { ACTOR_HUMS } from "../../content/audio/actor-hums.js";

export const SFX_LOOPS = new Set(["diveWind", ...Object.values(MACHINE_LOOPS).flat()]);
for (const { engine, music } of Object.values(VEHICLE_SOUNDS)) {
  if (engine) SFX_LOOPS.add(engine.idle).add(engine.low).add(engine.high);
  if (engine?.scrub) SFX_LOOPS.add(engine.scrub);
  if (music && samples[music.sample]) SFX_LOOPS.add(music.sample);
}
for (const { sample, rolling } of Object.values(ACTOR_HUMS)) {
  SFX_LOOPS.add(sample);
  if (rolling) SFX_LOOPS.add(rolling.sample);
}
export const SFX = createSampleBank(samples, SFX_LOOPS, SFX_LIMITS, SFX_VARIANTS);
// This bank belongs to the persistent inventory context. Opening a menu
// should never decode the world's loops and impacts a second time.
export const INVENTORY_SFX = createSampleBank({ grab: samples.grab });
