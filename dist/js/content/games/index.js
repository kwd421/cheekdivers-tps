import { SHOULDER_GAME } from "./shoulder.js";

// Synthetic rule fixtures can still supply their own world and movement data.
const unconfigured = { rules: Object.freeze({ wrappers: true }) };
export const GAMES = Object.freeze([SHOULDER_GAME]);
export const gameFor = map => map === SHOULDER_GAME.map ? SHOULDER_GAME : unconfigured;
