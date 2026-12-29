// AISystem methods: what the player is shown and told about enemies - the
// state cues over their heads, and the alerts a whistle or a door sends.
import { setHidden, setText } from "../../engine/ui/core/dom.js";
import { rulesOf } from "../../content/games/rules-of.js";
export const CUE_HEIGHT = 2.65;

const SIGHT_REASON = {
  height: ["높이 차 · 주변 수색", "높이 차 · 단서 추적"],
  range: ["시야 거리 밖 · 주변 수색", "시야 거리 밖 · 단서 추적"],
  fov: ["표적 방향 확인 · 주변 수색", "표적 방향 확인 · 단서 추적"],
  occlusion: ["시야 차폐 · 주변 수색", "시야 차폐 · 단서 추적"],
};

function cueWords(enemy) {
  switch (enemy.state) {
    case "patrol": return enemy.profile.name;
    case "return": return "경계 해제";
    case "alert": return enemy.threat.reacting ? "탄착 반응" : "위험 확인";
    case "suspicious": return "발견 의심";
    case "investigate": return enemy.threat.active && enemy.threat.kind === "hit"
      ? "피격 방향 추적" : enemy.threat.defensive ? "위험 방향 확인" : "소리·흔적 조사";
    case "search": return enemy.corpseSearch ? "아군 시체 확인" : enemy.threat.cautious ? "경계 수색" : "주변 수색";
    case "combat": return combatWords(enemy);
    default: return "";
  }
}

function combatWords(enemy) {
  if (enemy.crowdYield || enemy.yieldedThisFrame) return "아군 사선 겹침 해소";
  if (!enemy.canSee) {
    const reason = SIGHT_REASON[enemy.perceptionReason];
    return reason ? reason[enemy.combatSearching ? 0 : 1] : enemy.combatSearching ? "교전 중 흔적 수색" : "교전 중 마지막 단서 추적";
  }
  if (enemy.combatAdvance?.phase === "moving" || enemy.advancedThisFrame) return "사격 후 짧게 접근";
  if (enemy.combatAdvance?.phase === "pending") return "사격 후 접근 준비";
  if (enemy.meleeWinding) return "근접 공격 준비";
  if (enemy.signaling) return "지원 신호";
  if (enemy.firePhase === "ready") return "사격 준비";
  if (enemy.firePhase === "recovery") return "사격 후 재정비";
  if (enemy.firePhase === "aim" && enemy.route.role === "marksman") return "저격 조준";
  if (enemy.waitingForAlly) return "사선 대기";
  if (enemy.reloading) return "재장전";
  if (enemy.firingStance || enemy.turningToTarget) return "조준 중";
  if (enemy.attackIntent) return "공격 태세";
  if (enemy.actualMovementSpeed > 0.15) return "사거리·사선 접근";
  return enemy.navigator.request ? "경로 찾는 중" : "경계 중";
}

function placeTag(enemy, tag, rootInverse) {
  if (!tag) return;
  enemy.model.overhead(enemy.root.position, tag.userData.height, tag.position).applyMatrix4(rootInverse);
}

export const aiCueMethods = {
  updateCues() {
    this.hearing.draw();
    const now = performance.now();
    const p = this.player.root.position;
    // A map can go without the "?"/"!" state marks (enemyRules.stateMarks: false, field-combat.js);
    // the ?ai-log cues keep them.
    const marks = this.detailedCues || rulesOf(this.map).enemyRules?.stateMarks !== false;
    for (const enemy of this.enemies) {
      const label = enemy.cue;
      if (!label) continue;
      const distance = enemy.root.position.distanceTo(p);
      // Inert targets (the training dummy) have no AI state to show.
      if (!enemy.alive || !enemy.root.visible || distance > 38 || enemy.profile.inert) {
        setHidden(label, true);
        continue;
      }
      // The label's place is the engine's (world-ui.js, attached in
      // system-view.js cue()). Name tags ride the skin's overhead point.
      if (enemy.model?.overhead && (enemy.nameLabel || enemy.totalLabel)) {
        enemy.root.updateWorldMatrix(true, false);
        const inverse = this.view.cueRootInverse.copy(enemy.root.matrixWorld).invert();
        placeTag(enemy, enemy.nameLabel, inverse);
        placeTag(enemy, enemy.totalLabel, inverse);
      }
      const display = label.cueDisplay;
      const active = enemy.state === "combat";
      // Duckov-style: "!" pops when an enemy turns hostile, then the fight
      // carries no text (detailed ?ai-log cues keep the full state).
      if (active && !enemy.cueCombat) enemy.cueAlertUntil = now + 1500;
      enemy.cueCombat = active;
      const alerting = active && now < (enemy.cueAlertUntil || 0);
      // Hunting the player and looking at their box: "?" (user 2026-11-05).
      const boxCheck = enemy.seesBox && enemy.state !== "patrol" && enemy.state !== "return";
      label.classList.toggle("alert", active && !boxCheck);
      label.classList.toggle("named", !!enemy.profile.named);
      label.classList.toggle(
        "suspicious",
        boxCheck || (!active && enemy.state !== "patrol" && enemy.state !== "return"),
      );
      // Patrol and return show no mark (user 2026-11-05).
      setText(display.mark, !marks ? "" : boxCheck ? "?"
        : active ? (this.detailedCues || alerting ? "!" : "")
        : enemy.corpseSearch ? "!"
        : enemy.state === "search" ||
            enemy.state === "investigate" ||
            enemy.state === "alert"
          ? "?"
          : "");
      const wounded = enemy.health < enemy.profile.health;
      // Plain play shows no state words; named enemies keep their name.
      const named = Boolean(enemy.profile.named), name = named || this.detailedCues ? enemy.profile.name : "";
      const words = this.detailedCues ? cueWords(enemy) : "";
      const health = this.detailedCues && wounded ? Math.ceil(enemy.health) : null, full = enemy.profile.health;
      if (display.words !== words || display.health !== health || display.full !== full ||
          display.name !== name || display.named !== named) {
        display.words = words; display.health = health; display.full = full; display.name = name; display.named = named;
        const cue = this.detailedCues ? named ? name + " · " + words : words || name : name;
        setText(display.text, health === null ? cue : `${cue} · ${health}/${full}`);
      }
      const width = (active || wounded ? enemy.health / full : 0) * 100;
      if (display.width !== width) {
        display.width = width;
        display.fill.style.width = width + "%";
      }
      const opacity = enemy.state === "patrol" && distance > 18 ? "0.6" : "1";
      if (label.style.opacity !== opacity) label.style.opacity = opacity;
      // A label with nothing to show (no mark, no words: its bar is never
      // drawn, base.css) stays out of the page: the world UI places and the
      // browser restyles only the ones that show something.
      setHidden(label, !display.mark.textContent && !display.text.textContent || this.marks.covered(enemy));
    }
  },
};
