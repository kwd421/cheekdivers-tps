export const FIELD_RADAR = { span: 380, radar: { range: 50, seconds: 1.5 } };
export const LOOKS = [
  // Forest islands include smaller cover pieces, so they sit closer together.
  // cloudShadow: engine/render/cloud-shadow.js (false: none).
  { theme: "forest", coverSpacing: 13.5, look: { cloudShadow: { speed: 3, cover: 0.28, strength: 0.5 },
    // Median scene RGB from the green Helldivers reference (shadows, ground,
    // lit ground and fog). See the grade-fog results for the sample boxes.
    sceneLook: { shadows: "#283932", midtones: "#7b9d72", highlights: "#9eddaf",
      strength: 0.75, saturation: 0.94,
      haze: { color: "#9eddaf", wind: [0.95, -0.48], opacity: 0.66 } },
  } },
  { theme: "rocks", coverSpacing: 15, look: { cloudShadow: { speed: 4, cover: 0.2, strength: 0.4 }, sky: "#d6c8a4", fog: "#d6c8a4", ground: "#9a8a62", sun: "#ffdfa0", ambient: "#b9ab88", time: "늦은 오후", grass: false,
    // Amber dust median from the reference at [1255,135]–[1325,185].
    sceneLook: { shadows: "#36282d", midtones: "#845d56", highlights: "#9b7f6c",
      strength: 0.79, saturation: 0.93,
      haze: { color: "#a06f45", wind: [0.58, 0.98], opacity: 0.55, light: 2.8 } },
    terrain: { color: "#a39468", under: "#7a6c4a", tile: "tile_sandy_road", leaf: "#8f9450", pine: "#646a36" } } },
];

// The same field lighting can be applied to a different terrain. Only
// the mist height depends on the ground's lower inland percentile.
export function fieldSky(look, planet, seed, pal, low) {
  const { sceneLook } = look;
  const weather = (Math.imul(seed, 0x9e3779b1) >>> 0) / 4294967296;
  const dry = planet === "desert", warm = dry || (planet === "temperate" && weather > .68);
  const cloud = !warm && (planet === "frozen" || weather > .4);
  // Keep the horizon cool behind the field, including under warm light.
  // setSunHour warms shallow rays again. A high sun keeps white materials
  // readable, and leaves the warm accent for the edges of the clouds.
  // ELF 22 window and 37 sky. A low mist leaves the first foothills visible.
  const fog = dry ? "#e8c9a0" : cloud ? "#b9e2f6" : "#a2eaff";
  const light = dry ? "#fff2dc" : cloud ? "#f8fbff" : "#fffbf3";
  return { ...look, sky: dry || planet === "frozen" ? pal.sky : cloud ? "#89d8f7" : "#28d6fc", fog, sun: light, ambient: "#b8d8e0",
    sunOffset: warm ? [48, 64, -76] : cloud ? [-48, 78, -70] : [-76, 93, 38],
    cloudShadow: { ...look.cloudShadow, scale: 429, spread: 1610, cover: dry ? .16 : cloud ? .48 : .29,
      strength: cloud ? .25 : .21, soft: .17, height: 125, reach: 1280, rim: 21, bend: .16,
      light: dry ? "#fff2dc" : "#ffffff", shade: "#88cdf9" },
    sceneLook: { ...sceneLook, shadows: "#95b7d0", highlights: light, saturation: 1,
      air: { fog: cloud ? [25, 258] : warm ? [24, 308] : [22, 296], heightFog: [0, .021, .45],
        mist: [low + (cloud ? 5.5 : 3.8), 6, dry ? .24 : cloud ? 1 : .92],
        sky: { rise: cloud ? .55 : .49, deepen: cloud ? .84 : .94, glow: [.32, 7], tint: [.41, .85, 1] } },
      light: { sky: cloud ? "#c1e4ff" : "#a7cfff", bounce: dry ? "#7a6c4a" : "#e1e3f6",
        strength: cloud ? .66 : .64, sun: cloud ? 1.01 : 1.055, lift: .016, contrast: cloud ? .18 : .21,
        rigHighlights: cloud ? .76 : .92 },
      haze: { color: sceneLook.haze.color, opacity: 0, depth: [0, 1], edge: 0 } } };
}
