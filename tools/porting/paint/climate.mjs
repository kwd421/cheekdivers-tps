import { rgb, decode } from "./slots.mjs";
import { fieldSky, LOOKS, CLOUD_SHADOW_DEFAULTS, paperSwatches, paintAir, cloudSlide, cloudLevel } from "./inputs.mjs";

const scale = (v, k) => v.map(x => x*k);
const unit = v => scale(v, 1/Math.hypot(...v));

function light(look, daylight, dir, seconds) {
  const {air, light} = look.sceneLook;
  const sky = {...air.sky, zenith: decode(look.sky, air.sky.deepen), horizon: decode(look.fog)};
  const clouds = {...CLOUD_SHADOW_DEFAULTS, ...look.cloudShadow};
  paintAir(sky, [...sky.glow], paperSwatches(decode), daylight, 4*daylight*(1-daylight));
  const sun = rgb(decode(daylight === 1 ? look.sun : "#ffa061"));
  return {
    fogSky: [1, sky.rise, sky.glow[1], sky.haze],
    fogHorizon: rgb(sky.horizon), fogZenith: rgb(sky.zenith), fogTint: sky.tint,
    fogSunGlow: scale(sun, sky.glow[0]), fogSunDir: unit(dir),
    fogNear: air.fog[0], fogFar: air.fog[1], fogHeight: air.heightFog,
    fogBasin: [air.mist[0], 1/air.mist[1], air.mist[2]],
    sceneLookCurve: [...rgb(decode(light.sky,light.lift)), light.contrast],
    skySunset: [daylight, daylight === 0 ? 1 : 0],
    cloudSkySun: unit(dir), cloudShadowSlide: Object.values(cloudSlide({},clouds,seconds)),
    probeBeam: scale(sun, daylight*Math.PI*light.sun),
    probeSky: rgb(decode(light.sky, (.09+.91*daylight)*Math.PI*light.strength)),
    bounceIrradiance: rgb(decode(light.bounce, (.09+.91*daylight)*Math.PI*light.strength)),
  };
}

// Relight the prepared cameras whenever the sky palette or cloud
// settings change. Reuse the exact density bytes seen by both GPU hosts.
export function setClimate({defaults,frames,scene}, noise) {
  const look = fieldSky(LOOKS.find(x => x.theme === "forest").look, "temperate", 0, {}, 0);
  const c = {...CLOUD_SHADOW_DEFAULTS, ...look.cloudShadow};
  Object.assign(defaults,{
    cloudShadowShape: [1,1/c.scale,cloudLevel(noise,c.cover,c.scale,c.spread),c.strength],
    cloudShadowSpread: [1/c.spread,c.soft/2], cloudSkyLayer: [c.height,c.rim,c.reach,c.bend],
    cloudSkyLight: rgb(decode(c.light)), cloudSkyShade: rgb(decode(c.shade)),
    sceneLookSaturation: look.sceneLook.saturation,
  });
  Object.assign(scene,{cloudSpeed:c.speed,wind:c.wind});
  for (const frame of Object.values(frames))
    Object.assign(frame,light(look,frame.probeDaylight,frame.probeDirection,frame.probeSeconds));
}
