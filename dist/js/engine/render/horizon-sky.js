import * as THREE from "three";
import { CLOUD_SKY_GLSL, cloudShadowUniforms, cloudSkyUniforms } from "./cloud-shadow.js";
import { SKY_COLOUR, fogSkyUniforms, setFogSky } from "../core/fog.js";
import { animeRealism, gouache } from "../core/scene-look.js";

// Pale air near the horizon, a denser blue above it. Mix with the
// authored weather before sharing these colours with the world fog.
// The December 22 sun sheet has #6ac3ea high above #b1ebeb. Keep the
// more cobalt upper sky of the field, with cyan air below it.
const HORIZON = new THREE.Color("#c1f2f5"), BLUE = new THREE.Color("#27a4eb");
const PAPER_SKY = new THREE.Color("#5185e5"), PAPER_AIR = new THREE.Color("#bbecff");
const APRICOT = new THREE.Color("#ffbf85"), EVENING = new THREE.Color("#827bd1");
const BLUE_HAZE = new THREE.Color("#799fd9").toArray();
const PAPER_NIGHT = new THREE.Color("#172849"), PAPER_MIST = new THREE.Color("#485e79");
const DUSK = new THREE.Color("#6d7993"), HONEY = new THREE.Color("#ffdc8c");
const NIGHT = new THREE.Color("#001e66"), NIGHT_AIR = new THREE.Color("#012e91");
const NEAR_AIR = new THREE.Color("#88badf").toArray();

// The sky of a camera that looks level (third person): a dome round the eye,
// the scene's fog colour at and under the horizon and its background colour
// overhead, so what the fog takes at range fades into the sky with no edge
// and nothing shows past the map's end. Drawn after opaque terrain, at the far plane. Not
// tone mapped: three puts the background and the fog colour out through the
// output colour space alone, so the horizon equals a surface the fog has wholly.
// The map's clouds (cloud-shadow.js) are drawn in it over their shadows.
// Its colour is the engine fog's sky (core/fog.js reedlineSky): while it is
// up, fogged things take the sky's colour in their own direction.
//   rise    the sine of the height where the background colour is full
//   deepen  the background colour times this overhead (1: as it is)
//   glow    [strength, power]: the sun's light added round the sun's side
//           (strength x the sun's colour x cos^power of the angle to it)
//   tint    [r, g, b]: the map's fog colour times this for near haze
//   sun     the scene's sun light: the clouds' lit side and the glow face it
const VERTEX = `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
  gl_Position = p.xyww;
}`;
const FRAGMENT = `
varying vec3 vDir;
${SKY_COLOUR}
${CLOUD_SKY_GLSL}
// Tangent coordinates about the same ray the world light uses.
// Low sunlight reveals the eyes and the open beak.
vec3 littleSun(vec3 sky, vec3 dir) {
  vec3 right = cross(fogSunDir, vec3(0.,1.,0.));
  right = dot(right,right) < .0001 ? vec3(1.,0.,0.) : normalize(right);
  vec3 up = cross(right, fogSunDir);
  float low = 1. - smoothstep(.33,.49,fogSunDir.y);
  vec2 q = vec2(dot(dir,right), dot(dir,up)) / (.073 + .018 * low);
  float d = length(q);
  if (skySunset.y > .5) return mix(sky + vec3(.02,.04,.13)*exp(-d),vec3(.80,.91,1.),1. - smoothstep(.55,.60,d));
  // Same silhouette at every elevation. The left cheek curves into the chin.
  float crown = length(vec2(q.x + .12 * q.y - .25, q.y - .06)) - .93;
  float jaw = length(vec2(q.x + .40 * q.y + .20, 1.24 * (q.y + .18))) - 1.02;
  const float softness = .065;
  float blend = max(0., softness - abs(crown - jaw));
  float edge = min(crown, jaw) - (.25 / softness) * blend * blend;
  // A small warm aureole, plus diffraction along two axes with a fainter
  // diagonal pair. Keep these behind world geometry and the cloud layer.
  vec2 axes = abs(q);
  float ray = exp(-13. * min(axes.x,axes.y)) + .5 * exp(-10. * abs(axes.x - axes.y));
  float fringe = .64 * exp(-7.7 * max(0.,edge)) + (.29 + .46 * ray) * exp(-.56 * d);
  vec3 gold = mix(vec3(1.,.92,.52), vec3(1.,.56,.16),low);
  vec3 face = mix(vec3(1.,.996,.91), vec3(1.,.948,.67),low);
  // The jaw slopes down to screen right by 24.5 degrees. Use its axes for the whole face.
  vec2 p = mat2(.910, .414, -.414, .910) * q;
  vec2 eye = vec2(abs(p.x - .07) - .36, p.y - .105);
  float eyes = length(vec2(eye.x, 1.56 * eye.y + .56 * eye.x)) - .058;
  float beak = abs(max(abs(p.x - .05) * .94 - .6 * p.y - .14, p.y + .06)) - .018;
  face = mix(face, vec3(1.,.65,.19), low * (1. - smoothstep(-.016,.016,min(eyes,beak))));
  return mix(sky + gold * fringe * .47, face, 1. - smoothstep(-.046,.081,edge));
}
void main() {
  vec3 dir = normalize(vDir);
  float facing = max( dot( dir, fogSunDir ), 0.0 );
  vec3 sky = reedlineSky(dir);
  bool plainMoon = !animeRealism && skySunset.y > .5;
  if (plainMoon) sky += fogSunGlow * (1.2 * pow(facing, 100.0) + 3.0 * smoothstep(0.99965, 0.9998, facing));
  sky = skyClouds(sky, dir);
  if (!plainMoon && facing > .8 && fogSunGlow.r > .0) sky = littleSun(sky, dir);
  gl_FragColor = vec4(sky, 1.0);
  #include <colorspace_fragment>
}`;
export class HorizonSky {
  constructor(scene, { rise = 0.5, deepen = 1, glow = [0, 8], tint = [1, 1, 1], sun = null } = {}) {
    this.scene = scene;
    this.sun = sun;
    this.glow = glow;
    this.halo = [glow[0] * .31, glow[1]];
    this.deepen = deepen;
    this.horizon = new THREE.Color();
    this.rise = rise;
    this.tint = tint;
    const sunDir = new THREE.Vector3(0, 1, 0), noSun = new THREE.Color(0, 0, 0);
    this.air = { horizon: scene.fog.color, zenith: new THREE.Color(), rise, glow, tint, sunDir, sunColour: noSun };
    this.uniforms = { ...fogSkyUniforms(), ...cloudShadowUniforms, ...cloudSkyUniforms, animeRealism, gouache,
      skySunset: { value: new THREE.Vector2(1, 0) } };
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 12), new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: this.uniforms,
      side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false, toneMapped: false,
    }));
    this.mesh.name = "Horizon sky";
    this.mesh.frustumCulled = false;
    // The depth buffer rejects the covered fragments before sampling clouds.
    this.mesh.renderOrder = 1000;
    scene.add(this.mesh);
  }
  // Fogged surfaces need this frame's sky before the first world draw.
  update(daylight = 1, hour = 12) {
    const b = this.scene.background;
    this.air.zenith.copy(b?.isColor ? b : this.scene.fog.color).multiplyScalar(this.deepen);
    this.air.horizon = this.scene.fog.color;
    this.air.rise = this.rise;
    this.air.tint = this.tint;
    this.air.glow = this.glow;
    this.air.haze = animeRealism.value ? .23 * daylight : 0;
    const night = hour < 5 || hour > 20;
    this.uniforms.skySunset.value.set(daylight, night ? 1 : 0);
    const dusk = 4 * daylight * (1 - daylight);
    if (animeRealism.value) {
      this.air.horizon = this.horizon.copy(this.air.horizon).lerp(HORIZON, .84)
        .lerp(NIGHT_AIR, 1 - daylight).lerp(HONEY, dusk * .96);
      this.air.zenith.lerp(BLUE, .93).lerp(NIGHT, 1 - daylight).lerp(DUSK, dusk * .91);
      this.halo[0] = this.glow[0] * (.05 + daylight * .24 + dusk * .74);
      this.air.tint = NEAR_AIR;
      this.air.glow = this.halo;
      this.air.rise *= 1.04;
    } else if (gouache.value) {
      this.air.zenith.lerp(PAPER_SKY, .98).lerp(PAPER_NIGHT, 1 - daylight).lerp(EVENING, .95 * dusk);
      this.air.horizon = this.horizon.copy(this.air.horizon).lerp(PAPER_AIR, .86)
        .lerp(PAPER_MIST, 1 - daylight).lerp(APRICOT, dusk);
      this.halo[0] = this.glow[0] * (.08 + .92 * daylight + .55 * dusk);
      this.air.glow = this.halo;
      this.air.tint = BLUE_HAZE;
      this.air.haze = .129 * daylight;
      this.air.rise *= 1.02;
    }
    if (this.sun) {
      cloudSkyUniforms.cloudSkySun.value.subVectors(this.sun.position, this.sun.target.position);
      this.air.sunDir.copy(cloudSkyUniforms.cloudSkySun.value);
      this.air.sunColour = this.sun.color;
    }
    setFogSky(this.air);
  }
  dispose() {
    setFogSky(null);
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose(); this.mesh.material.dispose();
  }
}
