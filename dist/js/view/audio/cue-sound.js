import { CUE_SOUNDS } from "../../content/audio/cue-sounds.js";
import { SFX } from "./sfx-sounds.js";
import { HIT_SOUNDS } from "./hit-sounds.js";
import { GUN_SOUNDS } from "./gun-sounds.js";

// A combat cue played from its table entry (content/audio/cue-sounds.js).
// detail.at: where it is heard from (none: at the listener).
const BANKS = { sfx: SFX, hit: HIT_SOUNDS, gun: GUN_SOUNDS };
export function playCue(audio, name, detail = {}) {
  const sound = CUE_SOUNDS[name];
  if (!sound) return;
  if (sound.synth) audio[sound.synth]?.(sound.volume ?? 1, detail.at ?? null);
  else if (sound.tones) {
    if (!audio.running?.()) return;
    const out = audio.voiceAt(sound.gain, detail.at ?? null, sound.send ?? 0, sound.life);
    for (const layer of sound.tones) audio.toneLayer(out, layer);
  }
  else {
    const options = audio.voiceOptions(sound.gain, detail.at, sound.send);
    if (sound.variant) options.variant = sound.variant;
    BANKS[sound.bank]?.play(audio, sound.sample, options);
  }
}

// One stationary sound per working part. Follow the same load and water
// level as the replica. No simulated motor timer or per-frame audio messages.
export function machineSound(audio, work, state, frame) {
  const near = audio?.running?.() && !state.done &&
    Math.hypot(work.machine.x-frame.x, work.machine.z-frame.z) < 55;
  if (work.lathe) {
    const phase = state.progress * work.runs.length, first = (phase - 1) * work.lathe.pass;
    const heat = Math.min(1, phase), power = near && phase > 0 && phase < 3;
    const cutting = power && (first > work.lathe.seated && phase < 2 || phase > 2 && phase < 2.96);
    const torque = cutting ? .86 + .14 * Math.sin(phase * 47) : 0;
    motor(audio, work.runs[0], "workSpindle", power ? .4 + .48 * heat : 0, .54 + .51 * heat - .19 * torque);
    motor(audio, work.runs[1], "workTeeth", torque, 1.15 - .22 * torque);
    return;
  }
  const boost = Math.max(0, state.progress * 2 - 1);
  const fill = Math.min(1, state.progress * 2);
  motor(audio, work.runs[0], "workChannel", near ? Math.min(1, fill * 2.1) : 0, .77 + .3 * fill);
  motor(audio, work.runs[1], "workGenerator", near ? boost : 0, .54 + .27 * boost + .46 * (state.rpm || 0));
}

function motor(audio, run, sample, level, rate) {
  if (!level) {
    run.sound?.stop();
    run.sound = null;
    return;
  }
  if (!run.sound?.playing) {
    if (level < .03) return;
    const at = audio.listening ? run.source : null;
    run.sound = SFX.loop(audio, sample, audio.voiceOptions(.167, at, .09));
  }
  run.sound?.set(level, rate);
}
