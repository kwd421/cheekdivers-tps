// Engine-independent mix math. Metres, linear gain, Hz, audio-clock seconds.
// The spatial panner already applies inverse gain. Use the same value for
// arbitration, never multiply the rendered signal by it a second time.
export function inverseShare(distance, near = 1, rolloff = 1) {
  return near / (near + rolloff * Math.max(0, distance - near));
}

// Transmission is the fraction of unobstructed sound energy. A wall
// removes more treble than bass. Leave headroom for the source's own EQ.
export function wallCutoff(transmission) {
  return transmission >= 1 ? 0 : 720 + 7600 * transmission ** 2;
}

export function airCutoff(distance, near, sourceHz) {
  const far = Math.max(0, distance - near);
  if (far < 1) return sourceHz;
  const air = 950 + 17500 / (1 + .082 * far);
  return sourceHz ? Math.min(sourceHz, air) : air;
}
