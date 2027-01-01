// Diffuse ramps of the shared toon shader (nilo-toon.js), one row per kind of
// surface in one texture (ZZZ / Endfield: lit, a tinted band just before the
// terminator, shallow shadow, deep shadow). Across: u = N.L * 0.5 + 0.5, times
// the shadow map. Each stop multiplies the albedo by a linear tint after
// moving its saturation (1 = as painted): the shade is the surface's own
// colour, darker and a little more saturated, not one tint for every material.
// A material picks its row by name in data (`userData.toonRamp`; a GLB
// material's extras): "skin" gives skin the warmer, redder shade the
// references draw.
// Stops: [u, [r, g, b], saturation]; rows are filled linearly between them.
export const TOON_RAMP_ROWS = Object.freeze({
  // Two clear tones (user's pick, 2026-11-29, variant C): a warm, more
  // saturated shade up to u 0.58, a thin tinted band, then lit from 0.66.
  surface: [
    [0.00, [0.55, 0.46, 0.50], 1.3],
    [0.58, [0.58, 0.49, 0.52], 1.3],
    [0.62, [0.86, 0.74, 0.70], 1.2],
    [0.66, [1, 1, 1], 1],
    [1.00, [1, 1, 1], 1],
  ],
  skin: [
    [0.00, [0.78, 0.55, 0.53], 1.2],
    [0.20, [0.79, 0.56, 0.54], 1.2],
    [0.32, [0.90, 0.72, 0.68], 1.16],
    [0.40, [0.92, 0.75, 0.70], 1.16],
    [0.48, [0.98, 0.84, 0.78], 1.18],
    [0.53, [0.99, 0.88, 0.82], 1.1],
    [0.62, [1, 1, 1], 1],
    [1.00, [1, 1, 1], 1],
  ],
  // The skin row's steps without its colour: an unpainted body (the grey
  // common body; the skin row's red shade turned grey pink).
  plain: [
    [0.00, [0.66, 0.66, 0.68], 1],
    [0.20, [0.67, 0.67, 0.69], 1],
    [0.32, [0.80, 0.80, 0.81], 1],
    [0.40, [0.82, 0.82, 0.83], 1],
    [0.48, [0.90, 0.90, 0.91], 1],
    [0.53, [0.93, 0.93, 0.94], 1],
    [0.62, [1, 1, 1], 1],
    [1.00, [1, 1, 1], 1],
  ],
  // Pale industrial paint: broad cool fill in the shade, a narrower
  // sunlit transition. Chrome and glass keep their own specular lobe.
  coated: [
    [0.00, [.24,.31,.44], 1.03],
    [0.36, [.41,.50,.65], 1.06],
    [0.54, [.61,.69,.79], 1.04],
    [0.65, [.87,.88,.89], 1],
    [1.00, [1,1,1], 1],
  ],
});
export const RAMP_WIDTH = 128;

function fillRow(data, row, stops) {
  for (let x = 0; x < RAMP_WIDTH; x++) {
    const u = x / (RAMP_WIDTH - 1);
    let i = 1;
    while (i < stops.length - 1 && stops[i][0] < u) i++;
    const [u0, c0, s0] = stops[i - 1], [u1, c1, s1] = stops[i], k = Math.min(1, Math.max(0, (u - u0) / Math.max(1e-6, u1 - u0)));
    const at = (row * RAMP_WIDTH + x) * 4;
    for (let c = 0; c < 3; c++) data[at + c] = Math.round(255 * (c0[c] + (c1[c] - c0[c]) * k));
    data[at + 3] = Math.round(255 * (s0 + (s1 - s0) * k) / 2); // saturation 0..2
  }
}
export function rampBytes(rows = TOON_RAMP_ROWS) {
  const stops = Object.values(rows);
  const data = new Uint8Array(RAMP_WIDTH * stops.length * 4);
  stops.forEach((row, i) => fillRow(data, i, row));
  return data;
}

export const RECEIVE = 0.65, AO_REACH = 0.6;

export function rampCoordinate(normal, light, visibility, occlusion) {
  return `float u = dot( ${normal}, ${light} ) * 0.5 + 0.5;
  u *= mix( 1.0, ${visibility}, ${RECEIVE.toFixed(3)} );
  u = clamp( u - ( 1.0 - ${occlusion} ) * ${AO_REACH.toFixed(3)}, 0.0, 1.0 );`;
}

export const RAMP_SHADE = `float toonLuma( const in vec3 c ) { return dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ); }
vec3 toonShade( const in vec3 albedo, const in float u ) {
  vec4 ramp = texture2D( toonRamp, vec2( u, toonRampRow ) );
  return max( mix( vec3( toonLuma( albedo ) ), albedo, ramp.a * 2.0 ), vec3( 0.0 ) ) * ramp.rgb;
}`;
