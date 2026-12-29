import { BUTTER_ACTION_DURATIONS } from "../../content/actors/butter-profile.js";
// Matrices as Float64Arrays, as the view captures them (engine/lib/geometry/viewport.js).
const identity = () => ({ elements: Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1) });
export function createFrameInput(clips = BUTTER_ACTION_DURATIONS) {
  return { clips, pointer: { x: 0, y: 0 }, width: 1920, height: 1080,
    cameraZoom: 1, viewSize: 32, perspective: false, near: .1, far: 300, now: 0,
    world: identity(), inverseWorld: identity(), projection: identity(), inverseProjection: identity(),
    right: { x: 1, y: 0, z: 0 } };
}
