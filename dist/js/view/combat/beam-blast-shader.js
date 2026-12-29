import * as THREE from "three";

// The plasma ball's material for beam-blast-fx.js: after pixelfx's Plasma
// explosion (github.com/patch-gg/pixelfx, MIT), whose ball is turbulent
// bands swirling round a white heart, bright filaments through them and a
// rim boiling at the edge, swelling then hollowing out. Here two layers of
// a tiled turbulence (assets/fx/beam/plasma-noise.png, in its alpha) flow over a dome
// against each other; heat (the flow plus a rim lit toward the edge) is
// cut into the laser's colour bands (RAMP, dark to white) as pixelfx
// shades, not blended; from `hollow` the middle burns out to the rim. One
// draw for every ball; time and shape ride with the instance.
export const RAMP = ["#2a0610", "#5c0d1c", "#9a1428", "#d8243a", "#ff4d5e", "#ff8a94", "#ffd0d4", "#ffffff"];
const ramp = RAMP.map((c) => new THREE.Color(c));

// One camera-facing strip per incoming shot. Its axis stays fixed in the
// world. Across the strip a hot thread, flowing pink sleeve and thin broken
// corona share a single sample of the plasma map. Coverage blends the colour
// even when several escorts line up behind one another in the aiming view.
export function shaftMaterial(flow) {
  return new THREE.ShaderMaterial({
    name: "Fleet shafts", transparent: true, depthWrite: false, toneMapped: false,
    side: THREE.DoubleSide, forceSinglePass: true, vertexColors: true,
    uniforms: { noise: { value: flow }, scroll: { value: flow.offset },
      hot: { value: ramp[7] }, pink: { value: ramp[5] } },
    vertexShader: /* glsl */ `
      attribute vec4 fxData;
      varying vec2 vUv;
      flat varying vec2 vBeam;
      flat varying vec3 vRed;
      void main() {
        vec3 up = instanceMatrix[1].xyz;
        vec3 across = cross(up, cameraPosition - instanceMatrix[3].xyz);
        vec3 right = across * inversesqrt(max(1e-8, dot(across, across)));
        vec3 p = instanceMatrix[3].xyz + up * position.y + right * position.x * length(instanceMatrix[0].xyz);
        vUv = uv;
        vBeam = fxData.xy;
        vRed = color.rgb;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D noise;
      uniform vec2 scroll;
      uniform vec3 hot, pink;
      varying vec2 vUv;
      flat varying vec2 vBeam;
      flat varying vec3 vRed;
      void main() {
        float a = texture2D(noise, vUv * vec2(0.8, 3.0) + scroll + vec2(vBeam.y, 0.)).a;
        float r = abs(vUv.x * 2.0 - 1.0);
        float aa = min(0.23, fwidth(r) * 0.5);
        float w = 0.13 + 0.055 * vBeam.x;
        float core = 1.0 - smoothstep(w * 0.63 - aa, w + aa, r);
        float band = 1.0 - smoothstep(w, 0.5, r);
        float edge = 1.0 - smoothstep(0.01, 0.05 + aa, abs(r - 0.32 - a * 0.38));
        float sleeve = (1.0 - smoothstep(0.23, 1.0, r)) * (0.2 + 0.55 * a);
        float alpha = max(max(core, band), max(sleeve, 0.56 * edge));
        vec3 tint = mix(vRed, pink, band * 0.67 + edge * 0.28);
        gl_FragColor = vec4(mix(tint, hot, core), alpha * (1.0 - smoothstep(0.82, 1.0, vUv.y)));
        #include <colorspace_fragment>
      }`,
  });
}

const vertex = /* glsl */ `
attribute vec4 fxData;
flat varying vec4 vBlast;
varying vec2 vUv;
varying float vRim;
void main() {
  vBlast = fxData;
  vUv = uv;
  vec4 view = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  mat3 basis = mat3(instanceMatrix);
  vec3 scaledNormal = normal / vec3(dot(basis[0], basis[0]), dot(basis[1], basis[1]), dot(basis[2], basis[2]));
  vec3 n = normalize(normalMatrix * basis * scaledNormal);
  vRim = 1.0 - abs(dot(n, normalize(-view.xyz)));
  gl_Position = projectionMatrix * view;
}`;

const fragment = /* glsl */ `
uniform sampler2D noise;
uniform vec3 ramp[8];
flat varying vec4 vBlast;
varying vec2 vUv;
varying float vRim;
void main() {
  float time = vBlast.x, life = vBlast.y, hollow = vBlast.z;
  vec2 uv = vUv * vec2(3.0, 1.5) + vBlast.w;
  float a = texture2D(noise, uv + vec2(time * 0.35, -time * 0.9)).a;
  float b = texture2D(noise, uv * 1.7 - vec2(time * 0.6, time * 0.4) + a * 0.35).a;
  float flow = a * 0.55 + b * 0.45;
  // Filaments: thin bright lines where the two layers cross.
  float filament = 1.0 - smoothstep(0.0, 0.06, abs(a - b));
  float heat = flow * (1.0 - 0.6 * life) + vRim * 0.45 + filament * 0.35 * (1.0 - life);
  // The middle burns out from hollow on, the rim last.
  float burnt = smoothstep(hollow - 0.15, hollow, 1.0 - vRim + (flow - 0.5) * 0.4);
  heat *= 1.0 - burnt;
  if (heat < 0.12) discard;
  int band = int(clamp(floor(heat * 8.0), 0.0, 7.0));
  // A dark pink body and a few hot veins stay legible against sunlit
  // grass. The travelling ring and separate halo supply the additive light.
  gl_FragColor = vec4(ramp[band], min(0.85, heat * 0.88) * (1.0 - life * life));
  #include <colorspace_fragment>
}`;

export function plasmaMaterial(noiseTexture) {
  return new THREE.ShaderMaterial({
    uniforms: { noise: { value: noiseTexture }, ramp: { value: ramp } },
    vertexShader: vertex, fragmentShader: fragment,
    transparent: true, depthWrite: false, toneMapped: false,
  });
}
