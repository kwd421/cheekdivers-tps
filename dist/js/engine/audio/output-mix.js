// Linear gain. All time constants are in seconds.
export const OUTPUT = Object.freeze({
  attack: .006, release: .085,
  limiter: Object.freeze({ threshold: -9, knee: 4, ratio: 14, attack: .002, release: .16 }),
  knee: .56, ceiling: .8,
});

// Audio-clock gain envelopes live downstream of the user sliders. A burst
// extends one dip. It cannot multiply dips or raise a muted group.
class Dip {
  constructor(input, master) {
    const node = input.context.createGain();
    input.connect(node).connect(master);
    this.gain = node.gain;
    this.until = this.floor = 0;
  }
  push(now, level, hold) {
    const g = this.gain;
    if (this.until > now) {
      if (level >= this.floor && now + hold <= this.until) return;
      level = Math.min(level, this.floor);
    }
    this.until = Math.max(this.until, now + hold);
    this.floor = level;
    // setTarget is continuous when the previous curve runs into it.
    // Remove only future releases. Never jump to a sampled AudioParam.value.
    g.cancelScheduledValues(now);
    g.setTargetAtTime(level, now, OUTPUT.attack);
    g.setTargetAtTime(1, this.until, OUTPUT.release);
  }
}

// One output graph per context. The two limiters keep a loud volley
// from driving down the player's own feedback and imminent warnings.
export class OutputMix {
  constructor(c) {
    // WaveShaper clamps its input to [-1,1]. Reserve space for both
    // limiters to peak together; restore unity inside the transfer curve.
    const headroom = c.createGain(), sum = c.createWaveShaper();
    headroom.gain.value = .5;
    headroom.connect(sum);
    const span = OUTPUT.ceiling - OUTPUT.knee;
    sum.curve = Float32Array.from({ length: 4097 }, (_, i) => {
      const x = i / 1024 - 2, level = Math.abs(x);
      return level <= OUTPUT.knee ? x : Math.sign(x) * (OUTPUT.knee + span * Math.tanh((level - OUTPUT.knee) / span));
    });
    sum.connect(c.destination);
    const limiter = () => {
      const l = c.createDynamicsCompressor();
      for (const key in OUTPUT.limiter) l[key].value = OUTPUT.limiter[key];
      l.connect(headroom);
      return l;
    };
    this.master = c.createGain();
    this.master.connect(limiter());
    this.feedbackMaster = c.createGain();
    this.feedbackMaster.connect(limiter());
    // Option groups: world effects (with their reverb), combat feedback
    // (hit/kill/bleed ticks), ambience (room tone).
    this.bus = c.createGain();
    this.world = new Dip(this.bus, this.master);
    this.focusBus = c.createGain();
    this.focusBus.connect(this.feedbackMaster);
    this.feedbackBus = c.createGain();
    this.feedbackBus.connect(this.feedbackMaster);
    this.ambientBus = c.createGain();
    this.bed = new Dip(this.ambientBus, this.master);
    this.reverb = c.createConvolver();
    this.reverbReturn = c.createGain();
    this.reverb.connect(this.reverbReturn);
    this.reverbReturn.connect(this.bus);
  }
  accent(mix, now, audible) {
    if (!(audible >= mix.threshold) || !this.bus.gain.value) return;
    if (mix.world) this.world.push(now, mix.world, mix.hold);
    if (mix.bed) this.bed.push(now, mix.bed, mix.hold);
  }
  volume({ master, effects, feedback, ambient }) {
    this.master.gain.value = this.feedbackMaster.gain.value = master;
    this.bus.gain.value = this.focusBus.gain.value = effects;
    this.feedbackBus.gain.value = feedback;
    this.ambientBus.gain.value = ambient;
  }
}
