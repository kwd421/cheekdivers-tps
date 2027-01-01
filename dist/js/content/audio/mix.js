// Higher ranks keep a voice. Focus sounds keep the effects slider but
// bypass the world dip. Values are linear gains, holds are seconds.
export const WARNING = { rank: 3, focus: true, world: .53, bed: .35, hold: .145, threshold: .035 };
export const SPEECH = { rank: 2, focus: true, world: .71, bed: .51, hold: .25, threshold: .026 };
export const CONTACT = { rank: 2 };
export const IMPACT = { bed: .54, hold: .13, threshold: .095 };
// Keep the three continuous beds through a volley. A bird call may yield.
// Direct feedback, contact, speech and warnings all outrank these beds.
export const AMBIENCE = { rank: -1 };
export const FIELD_BED = { rank: .5 };

// Relative levels for the same calibrated recordings on any audio backend.
// Canopy and water are coverage fractions, interior is a shelter flag.
export function landscapeMix(out, canopy, water, interior) {
  out.fieldAir = interior ? .018 : .079 - .037 * canopy;
  out.canopy = canopy * (interior ? .016 : .094);
  out.creek = Math.sqrt(water) * (interior ? .019 : .084);
}

// Listener-relative burst mixing. Seconds, linear gain, direction cosine.
export const GUN_MIX = {
  ownTails: 6, fade: .055, history: 12, window: .095, referenceGain: .32,
  minRatio: Math.SQRT1_2,
  normal: { tails: 12, interval: .022, minDot: Math.cos(Math.PI / 6) },
  congested: { tails: 6, interval: .045, minDot: .5 },
};

// Three layers per shot: a broadband crack, a filtered noise body and a pitched
// thump. The room adds the tail through the shared reverb send.
export const SHOT = {
  pistol: { crackHz: 2600, crack: 0.007, bodyHz: 1500, body: 0.07, thump: [190, 72], thumpTime: 0.07, tail: 0.35, level: 0.8 },
  carbine: { crackHz: 2200, crack: 0.009, bodyHz: 1150, body: 0.09, thump: [150, 56], thumpTime: 0.09, tail: 0.45, level: 0.95 },
  shotgun: { crackHz: 1500, crack: 0.012, bodyHz: 720, body: 0.16, thump: [96, 40], thumpTime: 0.16, tail: 0.6, level: 1 },
  // Ours: a soft snap, no crack to speak of.
  slingshot: { crackHz: 900, crack: 0.003, bodyHz: 600, body: 0.03, thump: [140, 90], thumpTime: 0.05, tail: 0.1, level: 0.35 },
  marksman: { crackHz: 3000, crack: 0.01, bodyHz: 1000, body: 0.12, thump: [122, 45], thumpTime: 0.12, tail: 0.6, level: 1 },
};

// Reverb character per map. Basement concrete rings. Outdoors only slap back.
export const SPACES = {
  basement: { decay: 1.2, wet: 0.3, tone: 0.5, hum: true },
  bunker: { decay: 0.9, wet: 0.22, tone: 0.55, hum: false },
  clinic: { decay: 0.8, wet: 0.16, tone: 0.6, hum: false },
  outdoor: { decay: 1.6, wet: 0.07, tone: 0.35, hum: false },
};

// Category trims, calibrated against the previous synthesis by offline render.
export const LEVEL = { shot: 0.2, step: 1.3, door: 3.8, mech: 0.3, shout: 0.44, grab: 0.02, blast: 0.35 };
// Shout and grab by offline render: a shout up close a little under a near
// enemy shot (about -32 dB), a grab about -45 dB, over footsteps. // door x1.6 (user, 2026-11-02)
// Recorded shots and handling against the synth they replace (gun-sounds.js):
// about half as loud as a hit (user, 2026-10-28; shots near -20 dB, hits
// near -14 dB, measured offline). Shots: open to GUN_TOP Hz, their boom
// thinned below GUN_BOTTOM Hz; their harshness is softened in the files
// (3 kHz dip, attack compressed: assets/guns/LICENSE.txt), as the cut-off
// top and bottom only muffled them (user, 2026-10-28). Handling sounds stay
// cut above MECH_TOP Hz.
export const GUN_SHOT_LEVEL = 2.5, GUN_MECH_LEVEL = 1.6, GUN_TOP = 7000, GUN_BOTTOM = 120, MECH_TOP = 2800;
