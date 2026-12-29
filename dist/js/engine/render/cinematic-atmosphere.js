import * as THREE from "three";
import { SkyDome } from "./sky-dome.js";
import { RIG_LOOK, RIG_SCENE } from "./actors/rig-look.js";

// The look of a scripted shot over the raid's own (the way CinematicCamera is
// its camera): keys of numbers by time, eased, laid on the renderer's fog, sun,
// ambient lights, exposure and a sky dome, and read by rig actors. Renderer.
// updateCamera calls apply() after the camera. All of it is data (`spec.keys`);
// a channel a key leaves out keeps the key before's. weight 0..1 fades it
// over the game's own look (0: nothing is touched). Nothing is made per frame.
//   fogC fogNear fogFar     the fog (a dust cloud is a short fog)
//   sunC sunK               the sun's colour and its share of the map's own intensity
//   ambK                    the share of the map's ambient and sky light
//   exposure                the share of the map's exposure
//   skyTop skyMid skyLow glare haze   the sky dome (haze: how much of it is fog)
//   rigTint rimC rimK rigFogK         what a rig actor is dressed in (backlight rim, dust)
//   rigFogFar               the distance (m) at which the dust has a rig actor wholly (rigFogK); the fog's own far if left out
//   groundC                 the colour of the ground sheet (below)
//   wall                    how thick the haze wall is (0..1): fog for the far flat things
//   eyeGlow                 how much a rig actor's glowing parts shine (0..1, actors/rig-glow.js)
//
// The ground: a flat map ground draws unlit and unfogged, so the shot lays a
// sheet over it round the anchor (spec.ground: size m, shadow opacity): a
// fogged ground colour, and over it a shadow catcher for the sun's shadows.
// spec.ground.sheet false: no sheet (a scene whose own ground is lit and fogged).
// spec.sun: [x,y,z] toward the sun, held for the whole shot (the shadows
// need one direction); spec.sunColor: the glare's colour.
const CHANNELS = ["fogC", "fogNear", "fogFar", "sunC", "sunK", "ambK", "exposure", "skyTop", "skyMid", "skyLow", "glare", "haze",
  "rigTint", "rimC", "rimK", "rigFogK", "groundC", "wall", "eyeGlow", "rigFogFar"];
const SRGB = THREE.SRGBColorSpace;
const smooth = (u) => u * u * (3 - 2 * u);
const copy = (v) => Array.isArray(v) ? v.slice() : v;
export class CinematicAtmosphere {
  constructor(spec) {
    this.spec = spec;
    this.keys = [];
    for (const key of spec.keys) {
      const prev = this.keys.at(-1), next = { t: key.t };
      for (const name of CHANNELS) next[name] = copy(key[name] ?? prev?.[name]);
      this.keys.push(next);
    }
    this.dome = new SkyDome();
    const { size, shadow } = spec.ground;
    const plane = new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2);
    this.floor = new THREE.Mesh(plane, new THREE.MeshBasicMaterial({ color: 0x888888, fog: true, transparent: true }));
    this.shade = new THREE.Mesh(plane, new THREE.ShadowMaterial({ opacity: shadow, color: 0x24101c, fog: false }));
    this.floor.name = "Shot ground"; this.shade.name = "Shot ground shadow";
    this.shade.receiveShadow = true;
    this.shade.renderOrder = 1;
    // Everything the shot adds to the scene (the camera's driver adds them once, before the raid's shader compile).
    this.parts = spec.ground.sheet === false ? [this.dome.mesh, this.dome.wall] : [this.dome.mesh, this.dome.wall, this.floor, this.shade];
    this.sunDir = new THREE.Vector3(...spec.sun).normalize();
    this.time = 0; this.weight = 0; this.active = false; this.anchor = null;
    // The sampled values (read by rig actors: the `look`).
    this.v = {};
    for (const name of CHANNELS) this.v[name] = copy(this.keys[0][name]);
    // Colours are written as shown (sRGB, 0..1), like the dome's.
    this.saved = { fog: { r: 0, g: 0, b: 0 }, near: 0, far: 0, sun: { r: 0, g: 0, b: 0 }, sunI: 0, sky: 0, env: 0, fill: 0, exposure: 1,
      offset: new THREE.Vector3() };
  }
  aim(time, weight, anchor) { this.time = time; this.weight = weight; this.anchor = anchor; }
  sample(time) {
    const keys = this.keys, last = keys.length - 1;
    let i = 0;
    while (i < last - 1 && time >= keys[i + 1].t) i++;
    const a = keys[i], b = keys[Math.min(last, i + 1)];
    const k = b.t > a.t ? smooth(Math.min(1, Math.max(0, (time - a.t) / (b.t - a.t)))) : 1;
    for (const name of CHANNELS) {
      const out = this.v[name], from = a[name], to = b[name];
      if (from === undefined) { this.v[name] = undefined; continue; } // never keyed: the reader's fallback
      if (typeof out === "number" || out === undefined) this.v[name] = from + (to - from) * k;
      else for (let j = 0; j < out.length; j++) out[j] = from[j] + (to[j] - from[j]) * k;
    }
  }
  apply(render) {
    const w = this.weight;
    if (w <= 0) { if (this.active) this.release(render); else this.show(false); return; }
    if (!this.active) this.engage(render);
    this.sample(this.time);
    const v = this.v, s = this.saved, fog = render.scene.fog, mix = (value, base) => base + (value - base) * w;
    const fr = mix(v.fogC[0], s.fog.r), fg = mix(v.fogC[1], s.fog.g), fb = mix(v.fogC[2], s.fog.b);
    fog.color.setRGB(fr, fg, fb, SRGB);
    fog.near = mix(v.fogNear, s.near); fog.far = mix(v.fogFar, s.far);
    render.sun.color.setRGB(mix(v.sunC[0], s.sun.r), mix(v.sunC[1], s.sun.g), mix(v.sunC[2], s.sun.b), SRGB);
    render.sun.intensity = s.sunI * mix(v.sunK, 1);
    const amb = mix(v.ambK, 1);
    render.sky.intensity = s.sky * amb; render.envLight.intensity = s.env * amb; render.fill.intensity = s.fill * amb;
    render.renderer.toneMappingExposure = s.exposure * mix(v.exposure, 1);
    const u = this.dome.uniforms, camera = render.camera;
    u.skyTop.value.fromArray(v.skyTop); u.skyMid.value.fromArray(v.skyMid); u.skyLow.value.fromArray(v.skyLow);
    u.sunDir.value.copy(this.sunDir); u.sunColor.value.fromArray(v.sunC);
    u.hazeColor.value.set(fr, fg, fb);
    u.glare.value = v.glare; u.haze.value = v.haze; u.alpha.value = w;
    this.dome.mesh.position.copy(camera.position);
    const sheet = this.floor, g = v.groundC;
    sheet.material.color.setRGB(g[0], g[1], g[2], SRGB);
    sheet.material.opacity = w; this.shade.material.opacity = this.spec.ground.shadow * w;
    const wall = this.dome.wallUniforms;
    wall.color.value.set(fr, fg, fb); wall.density.value = v.wall * w;
    this.dome.wall.position.set(camera.position.x, this.anchor.y, camera.position.z);
    sheet.position.set(this.anchor.x, this.anchor.y + .03, this.anchor.z);
    this.shade.position.set(this.anchor.x, this.anchor.y + .04, this.anchor.z);
    const look = RIG_LOOK.uniforms;
    look.lookTint.value.set(mix(v.rigTint[0], 1), mix(v.rigTint[1], 1), mix(v.rigTint[2], 1));
    look.rimC.value.fromArray(v.rimC); look.sunV.value.copy(this.sunDir);
    look.rimK.value = v.rimK * w;
    look.sceneK.value = RIG_SCENE.take * (1 - w); // the shot dresses it (tint, rim, dust) in place of the scene's light and fog
    look.hazeC.value.set(fr, fg, fb); look.hazeK.value = v.rigFogK * w;
    look.hazeNear.value = 0; look.hazeFar.value = v.rigFogFar ?? fog.far;
    look.glowK.value = (v.eyeGlow ?? 0) * w;
  }
  show(on) { for (const part of this.parts) part.visible = on; }
  engage(render) {
    const s = this.saved, fog = render.scene.fog;
    this.active = true;
    fog.color.getRGB(s.fog, SRGB); s.near = fog.near; s.far = fog.far;
    render.sun.color.getRGB(s.sun, SRGB); s.sunI = render.sun.intensity;
    s.sky = render.sky.intensity; s.env = render.envLight.intensity; s.fill = render.fill.intensity;
    s.exposure = render.renderer.toneMappingExposure;
    s.offset.copy(render.sunOffset);
    render.sunOffset.copy(this.sunDir).multiplyScalar(s.offset.length());
    render.updateShadowBasis();
    render.sunLocked = true; render.sunStep = -1; // the shadow cache redraws
    if (render.staticShadow) render.staticShadow.suspended = true; // its shadow map is for the game's sun
    this.show(true);
    render.revision++;
  }
  release(render) {
    const s = this.saved, fog = render.scene.fog;
    this.active = false;
    fog.color.setRGB(s.fog.r, s.fog.g, s.fog.b, SRGB); fog.near = s.near; fog.far = s.far;
    render.sun.color.setRGB(s.sun.r, s.sun.g, s.sun.b, SRGB); render.sun.intensity = s.sunI;
    render.sky.intensity = s.sky; render.envLight.intensity = s.env; render.fill.intensity = s.fill;
    render.renderer.toneMappingExposure = s.exposure;
    render.sunOffset.copy(s.offset);
    render.updateShadowBasis();
    render.sunLocked = false; render.sunStep = null;
    if (render.staticShadow) { render.staticShadow.suspended = false; render.staticShadow.dirty = true; }
    this.show(false);
    const look = RIG_LOOK.uniforms;
    look.lookTint.value.set(1, 1, 1); look.rimK.value = 0; look.hazeK.value = 0; look.glowK.value = 0; look.sceneK.value = RIG_SCENE.take;
    render.revision++;
  }
}
