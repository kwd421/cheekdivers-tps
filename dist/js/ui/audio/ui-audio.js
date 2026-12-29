import { settings } from "../../rules/settings/settings.js";
import { WorldAudio } from "../../view/audio/world-audio.js";

import { SORTIE_CLIPS } from "../../content/audio/sfx-sounds.js";
import { createSampleBank } from "../../engine/audio/sample-bank.js";

// Keep the menu context between the field, the album and the flight deck.
// Other games only load the inventory sound.
const album = createSampleBank(SORTIE_CLIPS);
let audio = null;
export function prepareUiSound(sortie = false) {
  audio ||= new WorldAudio({ samples: false });
  audio.prepare();
  if (sortie && audio.context) album.preload(audio);
}
export function uiSound(name, volume = 1) {
  prepareUiSound();
  audio.resume();
  if (!SORTIE_CLIPS[name]) return audio[name]?.(volume);
  if (!audio.context) return;
  if (SORTIE_CLIPS[name][0].loop) {
    const voice = album.loop(audio, name, audio.voiceOptions(volume));
    voice?.set(1);
    return () => voice?.stop();
  }
  if (!SORTIE_CLIPS[name][0].music) {
    album.play(audio, name, audio.voiceOptions(volume));
    return;
  }
  if (!settings.sound.music || !settings.sound.master) return;
  // The same voice can be reassigned while we wait for the player to leave.
  let voice, order, stopped = false;
  const mix = audio.voiceOptions(volume*settings.sound.music, null, 0, 0, 0, audio.master);
  album.play(audio, name, mix, 0, {add(v) {
    if (stopped) return v.fadeOut(.035);
    voice = v;
    order = v.order;
  }});
  return () => {
    stopped = true;
    if (voice && voice.order === order) voice.fadeOut(.38);
  };
}
