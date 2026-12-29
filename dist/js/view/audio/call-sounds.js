// The call panel's beeps (user 2026-11-13, then "simpler"): each arrow a
// short clean two-note chord, the panel opening and closing one beep each, a
// faint hiss while it stays open. The chords are the user's (C#-A, B-G, D-B,
// E-C#, each up a minor sixth); which arrow gets which and the levels, ours.
const NOTE = (semitones) => 440 * 2 ** (semitones / 12); // from A4
const CHORDS = { up: [4, 12], down: [2, 10], left: [5, 14], right: [7, 16] };
const LEVEL = { key: 0.2, beep: 0.16, hiss: 0.006 };
const OPEN = 12, CLOSE = 7; // the panel's beeps: A5 up, E5 down

// Its boom is part of the recording, at the end of the flagship's charge.
export function soundCharge(audio, shell, gap, snaps) {
  snaps.length = 0;
  const hold = shell.time - shell.hit;
  for (let t = 0; t < hold; t += gap * (.6 + .8 * Math.random())) snaps.push(t);
  audio.explosion?.(1, shell.at, "charge");
  audio.fizzle?.(.5, shell.at, snaps);
}

export class CallSounds {
  constructor(audio) {
    this.audio = audio;
    this.hiss = null;
  }
  // One note: a plain triangle, quick in and out.
  note(out, frequency, length) {
    this.audio.tone(out, frequency, frequency, length - 0.004, 0.5, "triangle", 0, 0.004);
  }
  key(direction) {
    const chord = CHORDS[direction];
    if (!chord || !this.audio.running?.()) return;
    const out = this.audio.voiceAt(LEVEL.key, null, 0, 0.3);
    for (const n of chord) this.note(out, NOTE(n), 0.1);
  }
  beep(up) {
    if (!this.audio.running?.()) return;
    this.note(this.audio.voiceAt(LEVEL.beep, null, 0, 0.3), NOTE(up ? OPEN : CLOSE), 0.07);
  }
  // open: whether the panel is up this frame.
  update(open) {
    if (open !== this.open) {
      if (this.open !== undefined) this.beep(open);
      this.open = open;
      if (open) this.startHiss(); else this.stopHiss();
    }
  }
  startHiss() {
    const audio = this.audio;
    if (this.hiss || !audio.running?.()) return;
    const c = audio.context, out = audio.voiceAt(0, null, 0, Infinity);
    const source = c.createBufferSource();
    source.buffer = audio.white;
    source.loop = true;
    const { filter, gain } = audio.voices.attach(out, source, "noise");
    filter.type = "bandpass";
    filter.frequency.cancelScheduledValues(c.currentTime);
    filter.frequency.setValueAtTime(2600, c.currentTime);
    filter.Q.value = 0.6;
    gain.gain.cancelScheduledValues(c.currentTime);
    gain.gain.setValueAtTime(1, c.currentTime);
    const level = out.input.gain;
    level.setValueAtTime(0.0001, c.currentTime);
    level.linearRampToValueAtTime(LEVEL.hiss, c.currentTime + 0.15);
    source.start();
    this.hiss = out;
    this.hissOrder = out.order;
  }
  stopHiss() {
    const out = this.hiss;
    this.hiss = null;
    if (!out || out.order !== this.hissOrder) return;
    const gain = out.input.gain, t = this.audio.context.currentTime;
    gain.cancelAndHoldAtTime(t);
    gain.linearRampToValueAtTime(0.0001, t + 0.12);
    out.until = t + 0.15;
    out.layers?.source.stop(out.until);
  }
  dispose() { this.stopHiss(); }
}
