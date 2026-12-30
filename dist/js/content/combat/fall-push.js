// How a hit throws the body it fells or knocks down (rules/simulation/fall-push.js;
// a ragdoll shows it, view/actors/chibi-ragdoll.js): speed (m/s, times the
// attack's scale: a blast's closeness, a car's mass-adjusted closing speed)
// away from where the attack came from, lift (share of it upward), where it lands (chest, hips,
// head, or all: every part), tip (share of its sideways speed given once more
// to the chest, so a body thrown whole topples), kind (its row's name: a body
// may take a kind's push at its own share, view/actors/rigid-fall.js). Trial values (2026-12-06), not measured.
export const FALL_PUSH = Object.freeze({
  shot: Object.freeze({ kind: "shot", speed: 1.6, lift: 0.15, where: "chest" }),
  melee: Object.freeze({ kind: "melee", speed: 2.5, lift: 0.25, where: "chest" }),
  blast: Object.freeze({ kind: "blast", speed: 8, lift: 0.6, where: "all", tip: 0.5 }),
  // The rail catches the torso while the upper body keeps going.
  deck: Object.freeze({ kind: "blast", speed: 5.4, lift: .09, where: "head", tip: -.68 }),
  ram: Object.freeze({ kind: "ram", speed: .85, lift: .36, where: "all", tip: 0.5 }),
});
