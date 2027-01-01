import { HIT_SOUNDS as samples } from "../../content/audio/hit-sounds.js";
import { createSampleBank } from "../../engine/audio/sample-bank.js";
export const HIT_SOUNDS = createSampleBank(samples);

// A burst catching several targets together should confirm once, leaving
// separate space for the weak spot and the final accent on a down.
function ready(audio, key, gap) {
  if (!audio.running()) return false;
  const now = audio.context.currentTime;
  if (now - audio.hitTimes[key] < gap) return false;
  audio.hitTimes[key] = now;
  return true;
}

export function playHit(audio, weakPoint, sound, killed = false) {
  const field = !!audio.listening;
  // A scatter of pellets or a blast gets one contact and one voice.
  if (!ready(audio, !field && weakPoint ? "weakPoint" : "body", field ? .05 : .036)) return;
  const specific = HIT_SOUNDS.has(sound);
  if (field) {
    const plate = sound === "plate", custom = specific && !plate;
    const rate = .935 + .13 * audio.noiseRandom();
    const take = custom ? sound : killed ? (weakPoint ? "downCrit" : plate ? "downPlate" : "downSoft")
      : weakPoint ? (plate ? "chip" : "crack") : plate ? "plate" : "torso";
    const level = custom ? .42 : killed ? .37 : weakPoint ? .321 : plate ? .241 : .26;
    HIT_SOUNDS.play(audio, take,
      audio.voiceOptions(level, null, 0, 0, 0, audio.feedbackBus, rate));
    return;
  }
  const set = weakPoint ? "weakPoint" : specific ? sound : "body";
  const level = weakPoint ? .42 : specific ? .94 : .62;
  // The bell peaks in 5 ms, the body crack in 21 ms. Place their
  // transients together just behind the shot even at point-blank range.
  HIT_SOUNDS.play(audio, set, audio.voiceOptions(level, null, 0, 0, 0, audio.feedbackBus), weakPoint ? .016 : 0);
}

export function playDown(audio) {
  // In the field the falling gear is part of the final contact.
  if (audio.listening || !ready(audio, "down", .075)) return;
  const bell = audio.context.currentTime - audio.hitTimes.weakPoint < .036;
  HIT_SOUNDS.play(audio, "down", audio.voiceOptions(bell ? .22 : .36, null, 0, 0, 0, audio.feedbackBus), .043);
}

// Separate from the player's own hit marker, even in the same frame.
export function playHurt(audio) {
  if (!ready(audio, "hurt", .085)) return;
  HIT_SOUNDS.play(audio, "hurt", audio.voiceOptions(.39, null, 0, 0, 0, audio.feedbackBus));
}
