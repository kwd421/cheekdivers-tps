import * as THREE from "three";
import { SHADER_BASICS } from "../../engine/render/shader-basics.js";

export const BEAM_HIT_LIFE = 0.52;

// White, blue and amber from the supplied peak frame; red from the fade.
const palette = ["#fffae9", "#84d8fe", "#ffc26a", "#f95a30"].map(hex => new THREE.Color(hex));

const vertex = /* glsl */ `
attribute vec4 fxData;
flat varying vec4 vPhase;
flat varying vec2 vHit;
varying vec2 vPoint;
void main() {
  float t = fxData.x;
  float grow = 1.0 - pow(1.0 - min(t * 2.15, 1.0), 3.0);
  float ring = mix(0.14, 0.98, grow);
  float extent = max(1.03, ring + 0.48);
  vPhase = vec4(ring, extent, (1.0 - smoothstep(0.17, 1.0, t)) * smoothstep(0.0, 0.17, t),
    (1.0 - smoothstep(0.20, 0.91, t)) * smoothstep(0.02, 0.21, t));
  vHit = fxData.xy;
  vPoint = 2.0 * position.xy * extent;
  // Face the ground normal and let the camera set the flare's horizontal axis.
  vec3 up = instanceMatrix[1].xyz;
  float scale = length(up);
  up /= max(scale, 0.0001);
  vec3 cameraRight = vec3(viewMatrix[0].x, viewMatrix[1].x, viewMatrix[2].x);
  vec3 away = normalize(cross(up, cameraRight));
  vec3 right = cross(away, up);
  vec3 offset = (right * vPoint.x + away * vPoint.y) * scale;
  gl_Position = projectionMatrix * modelViewMatrix * (instanceMatrix[3] + vec4(offset, 0.0));
}`;

const fragment = /* glsl */ `${SHADER_BASICS}
uniform vec3 palette[4];
flat varying vec4 vPhase;
flat varying vec2 vHit;
varying vec2 vPoint;

float ridge(float distance, float width, float aa) {
  return 1.0 - smoothstep(max(0.0, width - aa), width + aa, abs(distance));
}

float soft(float distance, float width) {
  float f = max(0.0, 1.0 - abs(distance) / width);
  return f * f;
}

float arm(float along, float reach) {
  float left = max(0.0, 1.0 - abs(along) / reach);
  return left * (0.55 + 0.45 * left);
}

// Each octave samples polar-angle cells. Their displaced crests have
// independent brightness and length, so the finer rays split the broad fans.
float rays(float angle, float d, float cells, float seed, float aa, float tail) {
  float u = angle * cells;
  float value = reedHash(mod(floor(u), cells) + seed);
  float across = fract(u) - mix(0.26, 0.74, value);
  float length = mix(0.055, 0.46, value * value) * tail;
  float radial = smoothstep(-0.12, 0.03, d) * (1.0 - smoothstep(0.03, length, d));
  float width = mix(0.022, 0.085, value) * (1.0 - 1.3 * max(d, 0.0));
  return radial * soft(across, width + aa * cells) * smoothstep(0.22, 0.95, value);
}

void main() {
  vec2 p = vPoint;
  float t = vHit.x, seed = vHit.y * 29.0;
  float r = length(p), d = r - vPhase.x;
  vec2 pixel = fwidth(p) * 0.65;
  float aa = max(pixel.x, pixel.y);
  if (r > vPhase.y) discard;
  vec3 light = vec3(0.0);
  vec3 white = palette[0], blue = palette[1], amber = palette[2], red = palette[3];
  if (d > -0.14 && d < 0.46 && vPhase.z > 0.006) {
    float angle = (atan(p.y, p.x) + 3.14159265) * 0.15915494;
    if (abs(d) < 0.105) {
      // Wrap an anamorphic strip into a ring. Two uneven highlights travel
      // along its length, with the two colors offset across the narrow core.
      float sweep = cos(angle * 12.566371 + seed + 3.0 * t);
      float arc = smoothstep(-0.82, 0.94, sweep + 0.23 * sin(angle * 18.849556 + seed));
      float core = ridge(d, 0.009, aa);
      float lip = ridge(d + 0.032 + 0.005 * sweep, 0.004, aa);
      float cold = ridge(d - 0.016, 0.010, aa);
      float warm = ridge(d + 0.014, 0.010, aa);
      float glow = soft(d, 0.105);
      light += vPhase.z * (white * (core * (0.22 + 0.58 * arc) + 0.18 * lip)
        + blue * (cold * (0.16 + 0.46 * arc) + glow * (0.035 + 0.12 * arc))
        + mix(red, amber, arc) * warm * (0.58 - 0.34 * arc) + amber * glow * 0.07);
    }
    if (vPhase.w > 0.008) {
      float tail = mix(0.72, 1.0, t);
      float angularAA = aa * 0.23 / max(r, 0.18);
      float coarse = rays(angle, d, 25.0, seed, angularAA, tail);
      float fine = rays(angle, d, 71.0, seed + 13.0, angularAA, tail);
      light += vPhase.w * (amber * coarse * 0.68 + blue * fine * 0.65
        + white * coarse * fine * 0.54);
    }
  }

  // The first flare is a star. Its vertical arm falls away before the
  // horizontal spectral line and the last pin of light at the center.
  float flash = 1.0 - smoothstep(0.02, 0.28, t);
  float streak = 1.0 - smoothstep(0.12, 0.96, t);
  float width = mix(0.004, 0.018, flash);
  if (abs(p.y) < 0.11 || (flash > 0.0 && abs(p.x) < 0.11)) {
    float horizontal = arm(p.x, mix(0.68, 1.03, flash));
    float vertical = arm(p.y, mix(0.20, 0.74, flash));
    float split = mix(0.007, 0.017, flash);
    light += streak * horizontal * (white * ridge(p.y, width * (0.48 + 0.52 * horizontal), pixel.y) * (0.39 + 0.56 * flash)
      + blue * soft(p.y - split, width * 2.2 + pixel.y) * 0.64
      + mix(red, amber, flash) * soft(p.y + split, width * 2.2 + pixel.y) * 0.62);
    light += flash * vertical * (white * soft(p.x, width * (0.58 + vertical) + pixel.x)
      + blue * soft(p.x, width * 3.7) * 0.26);
    light += white * (flash * soft(r, 0.14) * 1.25 + streak * soft(r, 0.046) * 0.69);
  }

  if (r < vPhase.x + 0.18 && t > 0.08) {
    vec2 grid = (p * (1.0 - t * 0.13) + seed) * 10.0;
    vec2 cell = floor(grid);
    float mote = reedHash(cell);
    if (mote > 0.92) {
      vec2 pos = fract(grid) - mix(vec2(0.23), vec2(0.77), vec2(reedHash(vec2(mote, seed)), reedHash(vec2(mote, -seed))));
      light += mix(blue, white, mote) * ridge(length(pos), 0.10, aa * 10.0) * vPhase.z * 0.29;
    }
  }
  if (max(light.r, max(light.g, light.b)) < 0.003) discard;
  gl_FragColor = vec4(light, 1.0);
}`;

export function beamHitMaterial() {
  return new THREE.ShaderMaterial({
    name: "Beam impact",
    uniforms: { palette: { value: palette } },
    vertexShader: vertex, fragmentShader: fragment,
    transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending,
  });
}
