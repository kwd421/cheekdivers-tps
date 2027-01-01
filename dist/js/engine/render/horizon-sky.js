import * as THREE from "three";
import { CLOUD_SKY_GLSL, cloudShadowUniforms, cloudSkyUniforms } from "./cloud-shadow.js";
import { SKY_COLOUR, fogSkyUniforms, setFogSky } from "../core/fog.js";
import { paperSwatches, paintAir, SUN_DISC, SUN_LIGHT } from "./sky-paint.js";
import { AFTER_RAIN } from "./sunbreak.js";
import { animeRealism, gouache, sunbreak } from "../core/scene-look.js";

// Pale air near the horizon, a denser blue above it. Mix with the
// authored weather before sharing these colours with the world fog.
// The December 22 sun sheet has #6ac3ea high above #b1ebeb. Keep the
// more cobalt upper sky of the field, with cyan air below it.
const HORIZON = new THREE.Color("#c1f2f5"), BLUE = new THREE.Color("#27a4eb");
const CLEAR = paperSwatches(hex => new THREE.Color(hex), AFTER_RAIN);
const PAPER = paperSwatches(hex => new THREE.Color(hex));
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
${SUN_DISC}
void main() {
  vec3 dir = normalize(vDir);
${SUN_LIGHT}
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
    this.uniforms = { ...fogSkyUniforms(), ...cloudShadowUniforms, ...cloudSkyUniforms, animeRealism, gouache };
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
      this.air.horizon = this.horizon.copy(this.air.horizon);
      if (sunbreak.value) paintAir(this.air, this.halo, CLEAR, daylight, dusk, AFTER_RAIN);
      else paintAir(this.air, this.halo, PAPER, daylight, dusk);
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
