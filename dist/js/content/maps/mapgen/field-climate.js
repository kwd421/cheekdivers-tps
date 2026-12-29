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
