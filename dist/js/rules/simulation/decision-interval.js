// Baseline keeps the fixed decision cadence; combat movement is shared.
// Scheduled policies spread quieter decisions while keeping direct reactions.
export function decisionInterval(enemy) {
  if (enemy.decisionPolicy !== "scheduled") return .16;
  if (enemy.state === "combat" || enemy.state === "suspicious") return .16;
  if (enemy.state === "alert" || enemy.threat.active) return .25;
  if (enemy.state === "investigate") return .24;
  if (enemy.state === "search") return .35;
  return .45;
}
