import { settleNumbers } from "../lib/object-shape.js";
import { airCutoff } from "./acoustics.js";
import { hrtfTrim, LISTENER_GLIDE } from "./listener.js";
export const VOICES = 64, LAYERS_PER_VOICE = 5;

function moveAxis(param, value, t, now, glide) {
  if (now) {
    param.cancelScheduledValues(t);
    param.setValueAtTime(value, t);
  } else param.setTargetAtTime(value, t, glide);
}

class Voice {
  // muted: the pool's sink, connected to nothing (a sound with no voice left).
  constructor(audio, layers, muted = false) {
    const c = audio.context;
    this.audio = audio;
    this.input = c.createGain();
    this.high = c.createBiquadFilter();
    this.low = c.createBiquadFilter();
    this.pan = c.createStereoPanner?.();
    this.direct = c.createGain();
    this.spatial = this.pan && c.createGain();
    this.send = c.createGain();
    this.muted = muted;
    this.bus = this.path = null;
    this.connected = this.wet = false;
    // Placed in 3D (spatialize): low -> panner -> inSpace, made once.
    this.panner = this.inSpace = null;
    this.spaceGain = 1;
    this.placed = false;
    this.x = this.y = this.z = NaN;

    this.input.connect(this.high).connect(this.low).connect(this.direct);
    if (this.pan) this.low.connect(this.pan).connect(this.spatial);

    this.until = this.order = this.level = 0;
    // What keeps it from being taken (AudioVoicePool.take): its priority,
    // and how loud it is heard (its level where it plays; a loop's own set()
    // keeps it current), out of `life` seconds.
    this.priority = this.audible = this.life = 0;
    this.layers = null;
    this.slots = Array.from({ length: layers }, () => new Layer(this));
    settleNumbers(this, ["until", "level", "priority", "audible", "life"]);
  }

  // How loud it is heard now: a one-shot fades out over its life (a
  // recorded shot's echo tail), a held loop as loud as it was last set.
  heard(now) {
    return Number.isFinite(this.until) ? this.audible * Math.max(0, (this.until - now) / (this.life || 1)) : this.audible;
  }

  route({ gain = 1, at = null, cutoff = 0, lowCut = 0, send = 0, pan = 0, relative = false, rolloff, bus = this.audio.bus }, until, order) {
    const t = this.audio.context.currentTime;
    this.until = until;
    this.order = order;
    this.level = gain;
    this.input.gain.cancelScheduledValues(t);
    this.input.gain.setValueAtTime(gain, t);
    if (Number.isFinite(until)) this.input.gain.setValueAtTime(0, until);

    // Zero dB peaking filters pass the signal through with unity gain. The
    // two pan paths preserve the level of an unpanned mono signal.
    this.high.type = lowCut ? "highpass" : "peaking";
    this.sourceHz = cutoff;
    this.nextTone = t + .1;
    this.low.frequency.cancelScheduledValues(t);
    if (at && !relative && this.audio.listening && this.audio.ear) {
      const ear = this.audio.ear;
      cutoff = airCutoff(Math.hypot(ear.x - at.x, ear.y - at.y, ear.z - at.z), this.audio.listening.near ?? 1, cutoff);
    }
    this.low.type = cutoff || (at && this.audio.listening) || !Number.isFinite(until) ? "lowpass" : "peaking";
    if (lowCut) this.high.frequency.value = lowCut;
    this.ceiling = (this.audio.context.sampleRate || 48000) * .48;
    this.hz = Math.min(cutoff || this.ceiling, this.ceiling);
    if (this.low.type === "lowpass") this.low.frequency.setValueAtTime(this.hz, t);
    this.bus = bus;
    this.wet = send > 0;
    this.send.gain.value = Math.max(0, send);
    this.rolloff = rolloff;
    this.selectPath(at, pan);
    if (this.placed && !relative) this.place(at, true);
  }

  selectPath(at, pan = 0) {
    // A placed sound goes through the panner where the audio has a listener
    // (WorldAudio.listening), else through the stereo pan by panOf.
    this.placed = Boolean(at && this.panner && this.audio.listening);
    if (at) pan = !this.placed && this.audio.panOf ? this.audio.panOf(at) || 0 : 0;
    pan = Math.max(-.85, Math.min(.85, pan));
    if (this.placed) {
      // A reused slot must go back to the game's curve after a longer-range sound.
      const factor = this.rolloff ?? this.audio.listening.rolloff ?? 1;
      if (this.panner.rolloffFactor !== factor) this.panner.rolloffFactor = factor;
    }
    if (this.inSpace) this.inSpace.gain.value = this.placed ? this.spaceGain : 0;
    if (this.pan) {
      this.pan.pan.value = pan;
      this.direct.gain.value = pan || this.placed ? 0 : 1;
      this.spatial.gain.value = pan ? 1 : 0;
    }
    this.path = this.placed ? this.inSpace : pan && this.pan ? this.spatial : this.direct;
  }

  // A gain of zero still leaves upstream filters and panners in the render
  // graph. Only connect the selected path, from first layer to last release.
  connect() {
    if (this.connected || this.muted) return;
    this.path.connect(this.bus);
    if (this.wet) this.path.connect(this.send).connect(this.audio.reverb);
    this.connected = true;
  }
  disconnect() {
    if (!this.connected) return;
    this.path.disconnect();
    if (this.wet) this.send.disconnect();
    this.connected = false;
  }

  // A held sound's new place (a moving source's loop, each frame): glides
  // there in 30 ms (`now`: jumps).
  place(at, now = false, glide = .03) {
    // Passing null brings a held sound to the listener. Switch outputs only,
    // preserving its source, playback phase, filters and gain automation.
    if (!at && this.path === this.direct) return;
    const t = this.audio.context.currentTime;
    if (t >= this.nextTone || Boolean(at && this.audio.listening) !== this.placed) {
      this.nextTone = t + .1;
      const ear = this.audio.ear;
      let hz = this.sourceHz;
      if (at && ear && this.audio.listening)
        hz = airCutoff(Math.hypot(ear.x - at.x, ear.y - at.y, ear.z - at.z), this.audio.listening.near ?? 1, hz);
      hz = Math.min(hz || this.ceiling, this.ceiling);
      if (Math.abs(hz - this.hz) > this.hz * .01) this.low.frequency.setTargetAtTime(this.hz = hz, t, .055);
    }
    if (!at || (!this.placed && this.panner && this.audio.listening)) {
      this.disconnect();
      this.selectPath(at);
      this.priority = at ? 0 : 1;
      if (this.layers) this.connect();
      if (!at) return;
      now = true;
    }
    if (this.placed) {
      const p = this.panner;
      if (now || at.x !== this.x) moveAxis(p.positionX, this.x = at.x, t, now, glide);
      if (now || at.y !== this.y) moveAxis(p.positionY, this.y = at.y, t, now, glide);
      if (now || at.z !== this.z) moveAxis(p.positionZ, this.z = at.z, t, now, glide);
    } else if (this.pan && this.audio.panOf) {
      // Through the pan from now on (a sound that began dead ahead went direct).
      this.pan.pan.setTargetAtTime(Math.max(-0.85, Math.min(0.85, this.audio.panOf(at) || 0)), t, 0.03);
      this.direct.gain.value = 0;
      this.spatial.gain.value = 1;
      if (this.path !== this.spatial) {
        this.disconnect();
        this.path = this.spatial;
        if (this.layers) this.connect();
      }
    }
  }

  // An offset in world axes travels with the listener. Use the listener's
  // time constant too, so quick sideways movement cannot reverse the cue.
  follow(ear, now = false) {
    const p = this.point ||= {};
    p.x = ear.x + this.offset.x;
    p.y = ear.y + this.offset.y;
    p.z = ear.z + this.offset.z;
    this.place(p, now, LISTENER_GLIDE);
  }

  // The panner, made the first time (spec: WorldAudio.listening).
  spatialize({ panning = "HRTF", distance = "inverse", near = 1, rolloff = 1, far = 10000 }) {
    const c = this.audio.context;
    if (!this.panner) {
      this.panner = c.createPanner();
      this.inSpace = c.createGain();
      this.inSpace.gain.value = 0;
      this.low.connect(this.panner).connect(this.inSpace);
    }
    Object.assign(this.panner, { panningModel: panning, distanceModel: distance, refDistance: near,
      rolloffFactor: rolloff, maxDistance: far });
  }

  attach(source, order, kind) {
    let oldest = null;
    for (const layer of this.slots) {
      if (!layer.source) { oldest = layer; break; }
      if (!oldest || layer.order < oldest.order) oldest = layer;
    }
    if (oldest.source) oldest.release(true);
    oldest.attach(source, order, kind);
    return oldest;
  }

  // Faded out over `seconds` from now and freed then (a sound limited away,
  // sample-bank.js limits): no click, as a hard stop would make.
  fadeOut(seconds) {
    const t = this.audio.context.currentTime, end = t + seconds;
    if (!(this.until > end)) return;
    const gain = this.input.gain;
    gain.cancelScheduledValues(t);
    gain.setValueAtTime(gain.value, t);
    gain.linearRampToValueAtTime(0, end);
    this.until = end;
    for (let layer = this.layers; layer; layer = layer.next) layer.source.stop(end);
  }

  release() {
    while (this.layers) this.layers.release(true);
    this.until = 0;
  }
}

class Layer {
  constructor(voice) {
    const c = voice.audio.context;
    this.voice = voice;
    this.gain = c.createGain();
    this.filter = c.createBiquadFilter();
    this.filter.connect(this.gain);
    this.synth = false;
    this.source = this.next = this.prev = null;
    this.order = 0;
    this.ended = event => { if (event.target === this.source) this.release(false); };
  }

  attach(source, order, kind) {
    const voice = this.voice;
    this.synth = kind === "noise" || kind === "tone";
    if (this.synth) this.gain.connect(voice.input);
    voice.connect();
    this.order = order;
    this.source = source;
    this.next = voice.layers;
    if (this.next) this.next.prev = this;
    voice.layers = this;
    source.onended = this.ended;
    source.connect(kind === "noise" ? this.filter : kind === "tone" ? this.gain : voice.input);
  }

  release(stop) {
    const { source, voice, prev, next } = this;
    if (prev) prev.next = next;
    else voice.layers = next;
    if (next) next.prev = prev;
    this.source = this.prev = this.next = null;
    source.onended = null;
    source.disconnect();
    if (stop) source.stop();
    if (this.synth) this.gain.disconnect();
    if (!voice.layers) voice.disconnect();
  }
}

export class AudioVoicePool {
  constructor(audio, voices = VOICES, layersPerVoice = LAYERS_PER_VOICE) {
    this.audio = audio;
    this.order = 0;
    this.voices = Array.from({ length: voices }, () => new Voice(audio, layersPerVoice));
    this.followers = new Set();
    // Where a sound goes that takes no voice (take: null); its sources play to nothing.
    this.sink = new Voice(audio, layersPerVoice, true);
    // Since the pool was made: voices given, taken from a sound still
    // playing, and sounds refused (the diagnostics' and tests' count).
    this.stats = { started: 0, stolen: 0, dropped: 0 };
  }

  // Every voice placed in 3D from now on (WorldAudio.setListening).
  spatialize(spec) {
    const hrtf = (spec.panning ?? "HRTF") === "HRTF";
    for (const voice of this.voices) {
      voice.spatialize(spec);
      if (!hrtf) {
        voice.spaceGain = 1;
        voice.inSpace.gain.value = Number(voice.placed);
      }
    }
    if (hrtf) return hrtfTrim(this.audio.context.sampleRate)?.then(level => {
      for (const voice of this.voices) {
        if (voice.panner.panningModel !== "HRTF") continue;
        voice.spaceGain = level;
        if (voice.placed) voice.inSpace.gain.value = level;
      }
    });
  }

  // A voice for a sound of `life` seconds (Infinity: held until stopped):
  // a free one, else the one heard least among those of the lowest
  // priority, when the new sound outranks it (a higher priority, or the same
  // and louder; `audible`: how loud it will be heard, its gain by default).
  // Else none (null): the sound is quieter than all that play, and dropped
  // rather than cut one of them off.
  take(options, life, priority = 0, audible = options.gain ?? 1) {
    const now = this.audio.context.currentTime, n = this.voices.length;
    let voice = null, least = Infinity;
    for (let i = 0; i < n; i++) {
      const candidate = this.voices[i];
      if (candidate.until <= now) { voice = candidate; least = -Infinity; break; }
      const heard = candidate.heard(now);
      if (candidate.priority < (voice?.priority ?? Infinity) || candidate.priority === voice.priority && heard < least) {
        voice = candidate;
        least = heard;
      }
    }
    if (least !== -Infinity) {
      if (voice.priority > priority || voice.priority === priority && least >= audible) {
        this.stats.dropped++;
        return null;
      }
      this.stats.stolen++;
    }
    if (voice.order) {
      this.followers.delete(voice);
      voice.release();
    }
    voice.route(options, now + life, ++this.order);
    if (voice.placed && options.relative) {
      const offset = voice.offset ||= {};
      offset.x = options.at.x; offset.y = options.at.y; offset.z = options.at.z;
      voice.follow(this.audio.ear, true);
      this.followers.add(voice);
    }
    voice.priority = priority;
    voice.audible = audible;
    voice.life = life;
    this.stats.started++;
    return voice;
  }

  moveListener(ear) {
    if (!this.followers.size) return;
    const t = this.audio.context.currentTime;
    for (const voice of this.followers) {
      if (voice.until <= t) this.followers.delete(voice);
      else voice.follow(ear);
    }
  }

  attach(voice, source, kind) {
    return voice.attach(source, ++this.order, kind);
  }
}

function envelope(gain, now, t, attack, decay, level, floor) {
  gain.cancelScheduledValues(now);
  gain.setValueAtTime(floor, now);
  gain.setValueAtTime(floor, t);
  gain.linearRampToValueAtTime(level, t + attack);
  gain.exponentialRampToValueAtTime(floor, t + attack + decay);
}

// Identical schedule for live noise and for the fire mixed at load time.
export function scheduleNoise(c, source, filter, gain, buffer, {
  start = 0, type, frequency, q = 1, attack = 0.001, decay, level = 1, rate = 1, offset = 0,
}) {
  const now = c.currentTime, t = now + start;
  source.buffer = buffer;
  source.playbackRate.value = rate;
  filter.type = type;
  filter.Q.value = q;
  filter.frequency.cancelScheduledValues(now);
  filter.frequency.setValueAtTime(frequency, t);
  envelope(gain.gain, now, t, attack, decay, level, 0.0001);
  source.start(t, offset);
  source.stop(t + attack + decay + 0.02);
}

export function scheduleTone(c, source, gain, {
  start = 0, type = "sine", from, to = from, attack = 0.001, decay, level = 1,
  linear = false, floor = 0.0001, tail = 0.02,
}) {
  const now = c.currentTime, t = now + start, end = t + attack + decay;
  source.type = type;
  source.frequency.setValueAtTime(from, t);
  if (linear) source.frequency.linearRampToValueAtTime(to, end - 0.01);
  else source.frequency.exponentialRampToValueAtTime(to, end);
  envelope(gain.gain, now, t, attack, decay, level, floor);
  source.start(t);
  source.stop(end + tail);
}
