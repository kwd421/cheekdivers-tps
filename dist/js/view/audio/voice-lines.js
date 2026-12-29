import { VOICE_MEDIA } from "../../content/media.js";
import { createSampleBank } from "../../engine/audio/sample-bank.js";

// The player character's voice (버터; clips the user supplied, 2026-10-28):
// one clip of a set at random, on the effects bus, not placed in the world.
// A call's lines (content/calls.js voice): Sion's fleet, cut from the Fatima
// teaser PV, 1:51.1-2:14.5 uncut (the sortie line, "집행!", the bombardment's
// own sound; its first 0.56 s, the keying, left silent). Every call's
// keying, as its beacon's laser lights: the PV's 1:50.99-1:51.67 (two
// beeps, between a hit's tail and the next hit).
export const VOICE_LINES = createSampleBank(VOICE_MEDIA.lines);
// Twice the gunfire (user, 2026-10-28): about -24.8 dB against shots
// averaging -30.8 dB (offline, 100 ms windows).
export const LINE_LEVEL = VOICE_MEDIA.level;
