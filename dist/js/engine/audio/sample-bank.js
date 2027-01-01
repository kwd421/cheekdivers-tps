import { yieldTask } from "../lib/page-waits.js";

// Sound sets for WorldAudio: URLs, mono rate => Float32Array recipes or
// { url, offset?, duration?, fadeOut?, under?, sampleRate? } for a cue, region (s) or a layer under a recording. Each set's clips
// are decoded once per audio context (preload, or on first use) and one is
// picked at random per play, routed through WorldAudio.voice (gain, place,
// distance cut-off, reverb send).
// limits: { name: { voices, gap, fade } } (FMOD's max instances and
// cooldown): at most `voices` of that set heard at once, the oldest faded
// out over `fade` s for a new one, and none started within `gap` s of the
// last (a burst of the same blast: a few heard at their own times, not all
// summed into the limiter at once). Sets with none are not limited.
// A 3D source can override the panner's rolloff. spatialOnly leaves the
// stereo mix alone. promote is a source level ratio for cooldown priority.
const clips = new WeakMap(), layers = new WeakMap();
async function bake(rate, source, context = null) {
  // Cache the finished, read-only AudioBuffer for subsequent raids. Only
  // underlays need raw samples, never keep a second PCM copy of each clip.
  const cache = context ? clips : layers;
  if (cache.get(source)?.rate !== rate && typeof document !== "undefined") await yieldTask();
  if (cache.get(source)?.rate !== rate) {
    const data = source(rate);
    const value = context ? context.createBuffer(1, data.length, rate) : data;
    if (context) value.copyToChannel(data, 0);
    cache.set(source, { rate, value });
  }
  return cache.get(source).value;
}
async function prepareClip(context, source, sheets) {
  if (typeof source !== "function") {
    const url = source.url ?? source;
    // decodeAudioData normally expands low-rate material to the output
    // device's rate. One short-lived decoder per native rate serves the bank.
    const load = async () => {
      const rate = source.sampleRate;
      let decoder = context;
      if (rate && rate < context.sampleRate && typeof OfflineAudioContext === "function") {
        if (!sheets.has(rate)) {
          try { sheets.set(rate, new OfflineAudioContext(1, 1, rate)); }
          catch { sheets.set(rate, context); }
        }
        decoder = sheets.get(rate);
      }
      const bytes = await (await fetch(url)).arrayBuffer();
      return decoder.decodeAudioData(bytes);
    };
    // An uncut take with a baked layer is the only mutable input. Repeated
    // URLs elsewhere can share the same decode, including concurrent loads.
    const shared = source.duration > 0 || typeof source.under !== "function";
    if (shared && !sheets.has(url)) sheets.set(url, load());
    let buffer = await (shared ? sheets.get(url) : load());
    if (source.duration > 0) {
      // One download and decode for a sheet of short takes. Split at load so
      // no playback rate, late start or loop can bleed into the next take.
      const sheet = buffer, rate = sheet.sampleRate;
      const first = Math.round((source.offset ?? 0) * rate);
      const length = Math.min(sheet.length - first, Math.round(source.duration * rate));
      if (first < 0 || length < 1) throw new RangeError("Invalid audio region");
      buffer = context.createBuffer(sheet.numberOfChannels, length, rate);
      const fade = Math.min(length, Math.round((source.fadeOut ?? 0) * rate));
      for (let i = 0; i < sheet.numberOfChannels; i++) {
        buffer.copyToChannel(sheet.getChannelData(i).subarray(first, first + length), i);
        if (fade > 0) {
          const data = buffer.getChannelData(i);
          for (let j = 0; j < fade; j++) data[length - 1 - j] *= j / fade;
        }
      }
    }
    if (typeof source.under !== "function") return buffer;
    // Preserve the take, its channel balance and its duration. Layer
    // into the remaining headroom at load, leaving one voice at impact.
    const layer = await bake(buffer.sampleRate, source.under);
    for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
      const data = buffer.getChannelData(ch), n = Math.min(data.length, layer.length);
      for (let i = 0; i < n; i++) data[i] += layer[i] * Math.max(0, 1 - Math.abs(data[i]));
    }
    return buffer;
  }
  return bake(context.sampleRate, source, context);
}

// Optional mono variations made once from already decoded recordings.
// Each one plays on its original set's voice and shares its cooldown.
function mixTake(context, all, layers) {
  const rate = context.sampleRate;
  let length = 0;
  for (const [name, , speed = 1, delay = 0, skip = 0] of layers) {
    const input = all[name]?.[0]?.buffer;
    if (!input || !(speed > 0)) return null; // Keep the original if a supporting clip failed.
    length = Math.max(length, Math.ceil((input.length / (input.sampleRate || rate) - skip) * rate / speed + delay * rate));
  }
  const out = context.createBuffer(1, length, rate), wave = out.getChannelData(0);
  for (const [name, gain, speed = 1, delay = 0, skip = 0, fade = .001] of layers) {
    const source = all[name][0].buffer, sourceRate = source.sampleRate || rate;
    const input = source.getChannelData(0), first = Math.round(rate * delay), step = speed * sourceRate / rate;
    const rise = 1 / Math.max(1, rate * fade);
    for (let i = first, t = sourceRate * skip; t < input.length - 1; i++, t += step) {
      const k = Math.floor(t), level = gain * Math.min(1, (i - first) * rise);
      wave[i] += level * (input[k] + (t - k) * (input[k + 1] - input[k]));
    }
  }
  for (let i = 0; i < length; i++) {
    const peak = Math.abs(wave[i]);
    if (peak > .66) wave[i] = Math.sign(wave[i]) * (.66 + .2 * Math.tanh((peak - .66) / .2));
  }
  return out;
}

export function createSampleBank(sets, loops = null, limits = null, variants = null) {
  const decoded = new WeakMap(), seamless = new WeakMap(), empty = {};
  // Equal-length overlap at the wrap removes recording/edit and MP3 seams.
  const loopBuffer = (context, buffer) => {
    if (seamless.has(buffer)) return seamless.get(buffer);
    const overlap = Math.min(Math.floor(buffer.sampleRate * 0.12), Math.floor(buffer.length / 4));
    const length = buffer.length - overlap;
    const result = context.createBuffer(buffer.numberOfChannels, length, buffer.sampleRate);
    for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
      const source = buffer.getChannelData(channel), target = result.getChannelData(channel);
      target.set(source.subarray(overlap));
      for (let i = 0; i < overlap; i++) {
        const t = i / overlap;
        target[length - overlap + i] = source[length + i] * (1 - t) + source[i] * t;
      }
    }
    seamless.set(buffer, result);
    seamless.set(result, result);
    return result;
  };
  const buffers = (context, excluded) => {
    let bank = decoded.get(context);
    if (bank) return bank;
    const all = {}, pending = [], sheets = new Map();
    // Calls during initial decode (menus and the sound lab) keep a bounded
    // queue. The ready path does not make promises or copy voice options.
    const queue = Array.from({ length: 16 }, () => ({ clip: null, audio: null, voice: {}, point: {}, delay: 0, group: null }));
    const finish = clip => {
      clip.ready = true;
      for (const queued of queue) {
        if (queued.clip !== clip) continue;
        if (clip.buffer && queued.audio.context === context && queued.audio.running())
          playClip(bank, queued.audio, clip, queued.voice, queued.delay, queued.group);
        queued.clip = queued.audio = queued.group = null;
        queued.voice.at = queued.voice.bus = null;
      }
    };
    for (const [name, sources] of Object.entries(sets)) {
      if (excluded?.has(name)) continue;
      all[name] = sources.map(source => {
        const clip = { name, offset: source.duration > 0 ? 0 : source.offset ?? 0, buffer: null, ready: false };
        pending.push(prepareClip(context, source, sheets).then(buffer => {
          // Declared beds keep only the spliced PCM. An ordinary one-shot
          // can still request an independent seamless version via loop().
          clip.buffer = source.loop || loops?.has(name) ? loopBuffer(context, buffer) : buffer;
        }).catch(() => {}).then(() => finish(clip)));
        return clip;
      });
    }
    // Per limited set: its voices playing (voice, its order then, start), oldest first.
    const playing = {}, groups = new Map();
    for (const name in limits) {
      const list = playing[name] = [], group = limits[name].mix;
      if (group) {
        if (!groups.has(group)) groups.set(group, []);
        groups.get(group).push(list);
      }
    }
    const mixes = {};
    bank = { all, ready: Promise.all(pending), mixes, queue, cursor: 0, playing, groups };
    if (variants) bank.ready = bank.ready.then(async () => {
      for (const name in variants) {
        const takes = mixes[name] = [null];
        for (const layers of variants[name]) {
          if (typeof document !== "undefined") await yieldTask();
          takes.push(mixTake(context, all, layers));
        }
      }
    });
    decoded.set(context, bank);
    return bank;
  };
  // Keep small variations (a boot plant, the next impact in a burst)
  // from repeating immediately. Two clips still pick freely to avoid an
  // audible A-B-A-B pattern. Each context owns its own clip arrays.
  const last = new WeakMap();
  const pick = set => {
    if (!set?.length) return null;
    if (set.length < 3) return set[Math.floor(Math.random() * set.length)];
    const previous = last.get(set);
    let index = Math.floor(Math.random() * (set.length - (previous === undefined ? 0 : 1)));
    if (previous !== undefined && index >= previous) index++;
    last.set(set, index);
    return set[index];
  };
  // Check only the last live start. The pool can still refuse the new sound.
  const cooling = (list, start, gap = 0) => {
    for (let i = list.length - 1; i >= 0; i--) {
      const entry = list[i];
      if (entry.voice.order === entry.order && entry.voice.until > start) return start - entry.start < gap ? entry.voice : null;
    }
    return null;
  };
  // Retire old tails only after acquiring a voice. Recheck the order because
  // the pool may just have reassigned one of these slots to the new sound.
  const remember = (list, voice, start, count, fade, blend) => {
    let kept = 0;
    for (const entry of list) {
      if (entry.voice.order !== entry.order || entry.voice.until <= start) continue;
      // Keep each attack at its own position. Pass the sustained sound to
      // the next voice and let the last one ring out in full.
      if (blend && entry.blend && start - entry.start < blend.window) {
        entry.voice.fadeOut(blend.fade);
        entry.blend = false;
      }
      list[kept++] = entry;
    }
    list.length = kept;
    while (list.length && list.length >= count) list.shift().voice.fadeOut(fade);
    list.push({ voice, order: voice.order, start, blend });
  };
  // Reduce only new arrivals, in proportion to the remaining audible energy
  // of recent starts in this group. Distant or stolen voices leave room.
  const overlapGain = (bank, group, start) => {
    let power = 0;
    for (const list of bank.groups.get(group)) for (const entry of list) {
      const voice = entry.voice, age = start - entry.start;
      if (voice.order !== entry.order || voice.until <= start || age < 0 || age >= group.window) continue;
      power += voice.audible ** 2 * (1 - age / group.window);
    }
    return 1 / Math.sqrt(1 + power / group.level ** 2);
  };
  // A late decode can release a full queue on the same audio tick.
  // Count those starts against the same budget as a live burst.
  const playClip = (bank, audio, clip, options, delay, group) => {
    const start = audio.context.currentTime + delay, { name, buffer, offset } = clip;
    const rule = limits?.[name], spatial = audio.listening && options.at && !options.relative;
    const limit = rule?.spatialOnly && !spatial ? null : rule, mix = limit?.mix;
    const budget = audio.watch?.congested && limit?.congested ? limit.congested : limit;
    const rolloff = spatial ? limit?.rolloff ?? options.rolloff : options.rolloff;
    // Let each in-range accent start, even for simultaneous impacts.
    // Distant impacts share the regular take and its cooldown.
    const accent = limit?.accent;
    let variant = options.variant;
    if (accent && variant > accent.offset && spatial && audio.ear &&
      Math.hypot(options.at.x - audio.ear.x, options.at.y - audio.ear.y, options.at.z - audio.ear.z) > accent.reach)
      variant = Math.min(variant - accent.offset, accent.offset);
    const take = variant && bank.mixes[name]?.[variant];
    const accented = take && accent && variant > accent.offset;
    const recent = limit && !accented && cooling(bank.playing[name], start, budget.gap);
    // A quiet repeating impact can otherwise lock out a much stronger one.
    // Require both a larger source and a louder arrival at this listener.
    if (recent && !(spatial && budget.promote && options.gain > recent.level * budget.promote &&
      options.gain * audio.heard(options.at, rolloff) > recent.audible)) return;
    const trim = mix ? overlapGain(bank, mix, start) : 1;
    if (trim < 1 || rolloff !== options.rolloff)
      options = { ...options, gain: (options.gain ?? 1) * trim, rolloff };
    const voice = audio.playSample(take || buffer, options, delay, offset);
    if (voice && group) group.add(voice);
    if (voice && limit) remember(bank.playing[name], voice, start, budget.voices, limit.fade,
      take && limit.blend?.variants.includes(variant) && limit.blend);
  };
  return {
    has: (name) => Boolean(sets[name]),
    // Selection is fixed for the lifetime of this audio context.
    preload(audio, excluded) { return audio.context && buffers(audio.context, excluded).ready; },
    // Only the loading queue needs a snapshot of the recycled voice options.
    play(audio, name, voice = empty, delay = 0, group = null) {
      if (!audio.running() || !sets[name]) return false;
      const bank = buffers(audio.context), clip = pick(bank.all[name]);
      if (!clip) return false;
      if (clip.buffer) playClip(bank, audio, clip, voice, delay, group);
      else if (!clip.ready) {
        const queued = bank.queue[bank.cursor];
        bank.cursor = (bank.cursor + 1) % bank.queue.length;
        queued.clip = clip;
        queued.audio = audio;
        queued.delay = delay;
        queued.group = group;
        queued.voice.gain = voice.gain;
        if (voice.at) {
          queued.point.x = voice.at.x;
          queued.point.y = voice.at.y;
          queued.point.z = voice.at.z;
        }
        queued.voice.at = voice.at ? queued.point : null;
        queued.voice.relative = voice.relative;
        queued.voice.rolloff = voice.rolloff;
        queued.voice.variant = voice.variant;
        queued.voice.pan = voice.pan;
        queued.voice.send = voice.send;
        queued.voice.cutoff = voice.cutoff;
        queued.voice.lowCut = voice.lowCut;
        queued.voice.rate = voice.rate;
        queued.voice.bus = voice.bus;
        queued.voice.mix = voice.mix;
      }
      return true;
    },
    // A finite take driven by a replicated clock, in seconds. No queue:
    // resume at the current frame after late decode, a seek or voice theft.
    follow(audio, name, options, elapsed, active) {
      const now = audio.context.currentTime;
      if (active?.name === name && active.playing && Math.abs(now - active.start - elapsed) < .22) {
        active.track(options.at, now);
        return active;
      }
      active?.stop();
      const buffer = buffers(audio.context).all[name]?.[0]?.buffer;
      if (!buffer || elapsed < 0 || elapsed >= buffer.duration || !audio.running()) return null;
      const voice = audio.playSample(buffer, options, 0, elapsed);
      if (!voice) return null;
      const order = voice.order;
      if (elapsed > .06) {
        const gain = voice.input.gain;
        gain.setValueAtTime(0, now);
        gain.linearRampToValueAtTime(voice.level, now + .045);
      }
      return {
        name, start: now - elapsed,
        track(at, t) {
          if (t < voice.nextTone || !at) return;
          voice.place(at);
          voice.audible = voice.level * audio.heard(at, voice.rolloff);
        },
        get playing() { return voice.order === order && voice.until > audio.context.currentTime; },
        stop() { if (voice.order === order) voice.fadeOut(.047); },
      };
    },
    // A clip repeated until stop(), silent until set(level, rate).
    // place(at) moves it in the world, place(null) brings it to the listener.
    // A placed one (voice.at) fades in over `voice.fadeIn` or `listening.fadeIn`
    // seconds from its start, so that a source that comes into hearing does
    // not begin at its full level (set each frame carries the rise).
    // Null when no voice is free and every one is heard louder (the audio's
    // pool, voice-pool.js take): ask again later. `playing` turns false when
    // a louder sound took its voice: start it again.
    loop(audio, name, voice = empty, delay = 0, phase = 0) {
      if (!audio.running() || !sets[name]) return null;
      const c = audio.context, buffer = pick(buffers(c).all[name])?.buffer;
      if (!buffer) return null;
      const fade = (voice.at && (voice.fadeIn ?? audio.listening?.fadeIn)) || 0, born = c.currentTime + delay;
      const out = audio.voice(voice, Infinity);
      if (out === audio.voices?.sink) return null;
      const order = out.order, gain = out.input.gain, at = { ...voice.at }, rolloff = voice.rolloff;
      let placed = Boolean(voice.at), previous = -1, speed = 1;
      gain.setValueAtTime(0, c.currentTime);
      const clip = loopBuffer(c, buffer);
      const source = audio.sampleSource(out, clip, delay, true, 1, phase * clip.duration);
      return {
        get playing() { return out.order === order; },
        // Its source moved (a placed loop, every frame).
        place(to) {
          if (out.order !== order || (!to && !placed)) return;
          placed = Boolean(to);
          out.place(to);
          if (to) { at.x = to.x; at.y = to.y; at.z = to.z; }
        },
        set(value, rate = 1, glide = .08) {
          if (out.order !== order) return;
          const t = c.currentTime, rise = fade ? Math.max(0, Math.min(1, (t - born) / fade)) : 1;
          // A stationary machine can stay put while the listener moves.
          if (placed && t >= out.nextTone) out.place(at);
          const level = value * rise * out.level;
          if (level !== previous) gain.setTargetAtTime(previous = level, t, glide);
          // How loud it is heard (fading in: as it will be), for the pool to weigh it against new sounds.
          out.audible = value * out.level * (audio.heard?.(placed ? at : null, rolloff) ?? 1);
          if (rate !== speed) source.playbackRate.setTargetAtTime(speed = rate, t, 0.12);
        },
        stop() {
          if (out.order !== order || Number.isFinite(out.until)) return;
          const t = c.currentTime;
          gain.setTargetAtTime(0, t, 0.1);
          out.until = t + 0.8;
          source.stop(out.until);
        },
      };
    },
  };
}
