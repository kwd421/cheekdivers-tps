// Every actor carries a team tag. Two teams so far (user 2026-11-05); the rule
// that different teams are hostile follows Duckov Team.IsEnemy, whose other
// teams (scav, usec, lab, wolf, middle, all) are not ported.
export const TEAM = Object.freeze({ player: "player", enemy: "enemy" });

export function hostile(a, b) {
  return Boolean(a && b) && a !== b;
}
