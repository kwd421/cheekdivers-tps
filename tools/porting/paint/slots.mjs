// Host-independent names and decoding, also used by the offline compiler.
import { FIELD_PALETTE } from "./inputs.mjs";

export const rgb = ({r, g, b}) => [r, g, b];
export const linear = c => c < .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4;
export function decode(hex, gain = 1) {
  const [r, g, b] = hex.slice(1).match(/../g).map(h => {
    const c = parseInt(h, 16) / 255;
    return gain * linear(c);
  });
  return {r, g, b};
}

export function fieldSwatches() {
  return Object.fromEntries(Object.entries(FIELD_PALETTE).map(([key,hex]) => {
    if (!/^#[\da-f]{6}$/i.test(hex)) throw Error("Expected #RRGGBB for " + key);
    return ["field"+key[0].toUpperCase()+key.slice(1),rgb(decode(hex))];
  }));
}

export const samplerSources = {
  cloudShadowMap: "noise", riverBrush: "noise", meadowNoise: "noise",
  groundNoise: "noise", barkNoise: "noise", stoneNoise: "noise",
  toonRamp: "tints", meadowSheet: "sprays", groundMask: "mask", fieldMarks: "marks", tileRock: "rock", tileBank: "sand",
  uShoreHeights: "shore", riverLand: "landscape",
  riverMirror: "riverMirror", riverClouds: "riverClouds", riverBase: "riverBase", riverShield: "riverShield",
};
