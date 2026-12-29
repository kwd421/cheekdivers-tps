import { packed } from "./pack.js";

// Lazy even in Node: importing render warmup must not load a video asset.
const flights = [
  () => import("../../assets/loading-descent.mp4"),
  () => import("../../assets/loading-descent-2.mp4"),
  () => import("../../assets/loading-descent-3.mp4"),
  () => import("../../assets/loading-descent-4.mp4"),
];
export const LOADING_MEDIA = packed("media", "loading", {
  flight: (crew = 1) => (flights[crew - 1] ?? flights[0])().then(m => m.default),
});
