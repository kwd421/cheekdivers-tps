// How often another actor's skeleton is posed, by its distance from the
// player (engine/game/update-rate.js rows: the nearest row that fits).
// shipped: the rate a raid uses unless its game names another (rule poseRates). far: the graphics option "animationLod"
// (off by default, not in the menu: it shows, so it waits for the user's
// approval) poses actors past 6 m 30 times a second and past 12 m 15 times.
// shoulder: the third-person game (content/games/shoulder.js poseRates) shows
// actors large out to its guns' reach, where 30 a second under a body that
// moves every frame read as a walk with frames left out (user 2026-12-12).
export const POSE_RATES = {
  shoulder: [{ within: 60, hz: 60 }, { within: Infinity, hz: 30 }],
  shipped: [{ within: 8, hz: 60 }, { within: Infinity, hz: 30 }],
  far: [{ within: 6, hz: 60 }, { within: 12, hz: 30 }, { within: Infinity, hz: 15 }],
};
