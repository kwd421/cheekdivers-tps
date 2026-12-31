import { wallCutoff } from "../../engine/audio/acoustics.js";
import { CUE_SOUNDS, MACHINE_LOOPS } from "../../content/audio/cue-sounds.js";
import { SFX } from "./sfx-sounds.js";
import { HIT_SOUNDS } from "./hit-sounds.js";
import { GUN_SOUNDS } from "./gun-sounds.js";

// A combat cue played from its table entry (content/audio/cue-sounds.js).
// detail.at: where it is heard from (none: at the listener).
const BANKS = { sfx: SFX, hit: HIT_SOUNDS, gun: GUN_SOUNDS };
export function playCue(audio, name, detail = {}) {
  const sound = CUE_SOUNDS[name];
  // The work clock drives long, interruptible takes on every client.
  if (!sound || sound.tracked) return;
  if (sound.synth) audio[sound.synth]?.(sound.volume ?? 1, detail.at ?? null);
  else if (sound.tones) {
    if (!audio.running?.()) return;
    const out = audio.voiceAt(sound.gain, detail.at ?? null, sound.send ?? 0, sound.life);
    for (const layer of sound.tones) audio.toneLayer(out, layer);
  }
  else {
    const transmission = sound.mix && detail.at ? audio.transmission?.(detail.at) ?? 1 : 1;
    const options = audio.voiceOptions(sound.gain * Math.sqrt(transmission), detail.at, sound.send,
      wallCutoff(transmission), 0, audio.bus, 1, sound.mix);
    if (sound.takes) {
      // Rotate whole takes, each with its own impact and tail. Reuse the
      // same limiter for the same machinery, even during mass destruction.
      const index = audio.cueTakes ||= {};
      options.variant = index[name] = ((index[name] ?? -1) + 1) % sound.takes;
    }
    if (sound.variant) options.variant = sound.variant;
    BANKS[sound.bank]?.play(audio, sound.sample, options);
  }
}

// One stationary sound per working part. Follow the same load and water
// level as the replica. No simulated motor timer or per-frame audio messages.
export function machineSound(audio, work, state, frame) {
  const origin = work.edition && state.finish > 0 ? work.cargo.dock : work.machine;
  const near = audio?.running?.() && !state.done &&
    Math.hypot(origin.x-frame.x, origin.z-frame.z) < 55;
  if (work.edition) {
    const run = work.runs[work.runs.length - 1], delivery = state.finish > 0;
    const position = delivery ? state.finish : (state.progress * work.runs.length - work.runs.length + 1) * run.seconds;
    const point = delivery ? work.cargo.dock : run.source;
    const cue = CUE_SOUNDS[delivery ? work.finishCue : run.cue];
    if (!near || position < .0001 || position >= (delivery ? work.finishSeconds : run.seconds)) {
      run.sound?.stop();
      run.sound = null;
    } else {
      run.sound = SFX.follow(audio, cue.sample, audio.voiceOptions(cue.gain, audio.listening ? point : null, cue.send),
        position, run.sound);
    }
    return;
  }
  if (work.lathe) {
    const phase = state.progress * work.runs.length, first = (phase - 1) * work.lathe.pass;
    const heat = Math.min(1, phase), power = near && phase > 0 && phase < 3;
    const cutting = power && (first > work.lathe.seated && phase < 2 || phase > 2 && phase < 2.96);
    const torque = cutting ? .86 + .14 * Math.sin(phase * 47) : 0;
    motor(audio, work.runs[0], MACHINE_LOOPS.statue[0], power ? .4 + .48 * heat : 0, .54 + .51 * heat - .19 * torque);
    motor(audio, work.runs[1], MACHINE_LOOPS.statue[1], torque, 1.15 - .22 * torque);
    return;
  }
  const boost = Math.max(0, state.progress * 2 - 1);
  const fill = Math.min(1, state.progress * 2);
  motor(audio, work.runs[0], MACHINE_LOOPS.mill[0], near ? Math.min(1, fill * 2.1) : 0, .77 + .3 * fill);
  motor(audio, work.runs[1], MACHINE_LOOPS.mill[1], near ? boost : 0, .54 + .27 * boost + .46 * (state.rpm || 0));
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
