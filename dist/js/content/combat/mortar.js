// Metres from the centre of the feet, yaw about +Y. The trunnion
// moves with yaw, the bore sits above it and pitches about it.
export const TRUNNION = [0, .93, -.24], BORE_HEIGHT = .117, MUZZLE = .665;
export const MORTAR_BORE = { z: TRUNNION[2], height: BORE_HEIGHT, length: MUZZLE };
export const SHOT_SECONDS = 2 / 3; // Captured recoil, independent of reloading.
