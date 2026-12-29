// Presentation values only. Durations are ms, motors are 0..1, trigger
// strength is 1..8 and travel positions are the DualSense zones 0..9.
export const AIM_TRIGGER = { mode: "resistance", start: 3, strength: 2 };

export const WEAPON_HAPTICS = {
  pistol: { trigger: { mode: "weapon", start: 4, end: 7, strength: 4 }, shot: { duration: 65, strong: 0.25, weak: 0.62 } },
  pm: { trigger: { mode: "weapon", start: 5, end: 8, strength: 6 }, shot: { duration: 85, strong: 0.45, weak: 0.73 } },
  slingshot: { trigger: { mode: "resistance", start: 2, strength: 3 }, shot: { duration: 55, strong: 0.09, weak: 0.36 } },
  smg: { trigger: { mode: "vibration", start: 4, strength: 3, frequency: 28 }, shot: { duration: 49, strong: 0.22, weak: 0.46 } },
  carbine: { trigger: { mode: "vibration", start: 5, strength: 4, frequency: 22 }, shot: { duration: 70, strong: 0.42, weak: 0.59 } },
  shotgun: { trigger: { mode: "weapon", start: 4, end: 8, strength: 7 }, shot: { duration: 130, strong: 0.83, weak: 0.92 } },
  marksman: { trigger: { mode: "weapon", start: 6, end: 8, strength: 5 }, shot: { duration: 95, strong: 0.60, weak: 0.73 } },
  theExit: { trigger: { mode: "weapon", start: 6, end: 8, strength: 7 }, shot: { duration: 140, strong: 0.89, weak: 0.76 } },
  polanMusket: { trigger: { mode: "weapon", start: 5, end: 8, strength: 7 }, shot: { duration: 155, strong: 0.95, weak: 0.65 } },
};

export const EVENT_HAPTICS = {
  "reload-start": { duration: 50, strong: 0.10, weak: 0.22 },
  "reload-seat": { duration: 75, strong: 0.16, weak: 0.40 },
  "damage.player": { duration: 125, strong: 0.72, weak: 0.42 },
  "damage.confirm": { duration: 43, strong: 0.12, weak: 0.34 },
  "grenade.explode": { duration: 330, strong: 1, weak: 0.72, range: 22 },
  "heavy-step": { duration: 95, strong: 0.63, weak: 0.13 },
};
