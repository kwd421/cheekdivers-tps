// A moving front crosses the field in world space. The root supplies its
// response time so a flower and its stem always agree as the wind passes.
export const GRASS_WIND = `
uniform float grassTime;
vec3 grassFront(vec2 at, float curl, float seed, float delay) {
  float phase = dot(at, vec2(.32,.21)) - grassTime * 1.47 + curl * .94 + seed * .44 + delay;
  float sweep = smoothstep(-.12,.98,sin(phase));
  float ripple = sin(phase * 2.21 - grassTime * 1.29 + seed * 2.8);
  vec2 heading = vec2(.84,.54) + vec2(-.16,.24) * curl;
  return vec3(heading * (.177 * sweep - .043 + .035 * ripple), sweep);
}
`;
