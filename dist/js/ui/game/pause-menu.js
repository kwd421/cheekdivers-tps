import { contentText } from "../../content/pack.js";
import { gameFor } from "../../content/games/index.js";
import { orderSheet } from "./ready-room.js";
import { GameMenu } from "./game-menu.js";
import { actionKey } from "../../rules/settings/settings.js";
import { hitches } from "../../engine/profiler/hitch-recorder.js";

// Raid Esc menu: pauses the world; options live in the shared GameMenu.
export class PauseMenu {
  constructor(mode, onSuspend) {
    this.mode = mode;
    this.onSuspend = onSuspend;
    const kit = mode.map && gameFor(mode.map.id).kit, deck = kit?.deck;
    const items = [
      { label: "계속하기 Esc", data: "resume", action: () => this.close() },
      // The hitch record (engine/profiler/hitch-recorder.js) as a file.
      { label: "끊김 기록 저장 F7", data: "hitches", count: () => hitches.count, action: () => hitches.save() },
    ];
    if (mode.onCoop) items.push({ label: "협동 출격", data: "coop", action: () => { this.close(); mode.onCoop(); } });
    if (mode.onTitle) items.push({ label: "시작 화면으로", data: "title", action: () => { this.close(); mode.onTitle(); } });
    if (!mode.shelter) items.push(
      { label: deck ? "작전 나가기" : "메인 메뉴로", data: "suspend", action: () =>
        this.menu.confirmReload(onSuspend, deck && mode.coop?.index === 0
          ? "방장이 나가면 분대의 작전이 종료됩니다." : "출격 진행은 저장되지 않습니다.", deck ? "나가기" : "확인") },
    );
    if (mode.input.diagnostics)
      items.push({ label: "내 캐릭터 가림 진단", action: () => {
        const result = mode.visibility.inspectCameraRay(mode.render.worldUI, mode.player.root.position);
        console.info("[REEDLINE CAMERA OCCLUSION] " + JSON.stringify(result));
        this.menu.status(`가림 후보 ${result.hits.length}개 · 콘솔`);
      } });
    this.menu = new GameMenu({ eyebrow: contentText("pause.eyebrow"), title: mode.coop ? "출격 메뉴" : "일시정지", items, haptics: mode.input.haptics,
      onReload: (apply) => {
        this.menu.confirmReload(() => { apply(); location.reload(); }, "출격 진행은 저장되지 않습니다.", "확인");
      } });
    this.panel = this.menu.panel;
    if (deck) {
      this.panel.classList.add("flight-pause");
      this.panel.querySelector(".eyebrow").textContent = deck;
      if (mode.coop) this.panel.querySelector(".menu-note").textContent = "전투가 계속 진행됩니다.";
      const main = this.menu.main;
      main.querySelector("[data-resume]").innerHTML = "계속하기 <kbd>Esc</kbd>";
      main.append(main.querySelector("[data-suspend]"), main.querySelector("[data-hitches]"));
      // The same orders as the ship's table, also available to a guest
      // who never stopped at the table. Use the actual generated pair.
      this.orders = document.createElement("aside");
      this.orders.setAttribute("aria-label", "작전 지령서");
      this.orders.className = "rr-plan";
      this.orders.hidden = true;
      main.after(this.orders);
      this.jobs = kit.jobs;
      this.panel.onkeydown = e => {
        if (this.menu.capturing || this.menu.confirmation || e.altKey || e.metaKey || e.ctrlKey) return;
        const list = e.target.closest(".menu-main, .option-tabs");
        if (!list) return;
        const step = list === main ? { ArrowUp: -1, ArrowDown: 1 } : { ArrowLeft: -1, ArrowRight: 1 };
        if (!step[e.key]) return;
        e.preventDefault();
        const buttons = [...list.querySelectorAll("button:enabled:not([hidden])")];
        const to = buttons[(buttons.indexOf(e.target) + step[e.key] + buttons.length) % buttons.length];
        to.focus();
        if (list !== main) to.click();
      };
    }
    this.key = (e) => {
      if (
        e.code !== "Escape" ||
        e.repeat ||
        e.defaultPrevented ||
        mode.preparing ||
        (!mode.paused && (mode.player.dead || mode.mission.mapOpen)) ||
        // A key queued before the browser reported the unlock belongs to
        // that same press. A new press can close the menu immediately.
        e.timeStamp <= mode.input.lockLostAt
      )
        return;
      e.preventDefault();
      if (!mode.paused) this.open();
      else if (!this.menu.back()) this.close(true);
    };
    this.release = (e) => {
      if (e.code !== "Escape" && e.type !== "blur") return;
      mode.input.lockLostAt = undefined;
      if (!mode.paused) mode.input.lockBlocked = false;
    };
    window.addEventListener("keydown", this.key);
    window.addEventListener("keyup", this.release, true);
    window.addEventListener("blur", this.release);
  }
  open() {
    if (this.mode.preparing || this.mode.player.dead) return;
    this.mode.paused = true;
    this.mode.combat.ai.audioView.hold(true);
    if (!this.mode.coop) this.mode.sendRuleCommand("combat.enemyFire.pauseTriggers");
    this.mode.input.active = false;
    this.mode.input.lockBlocked = true;
    this.mode.input.blur();
    this.mode.sendRuleCommand("combat.aim.reset");
    this.mode.sendRuleCommand("player.cancelPath");
    this.menu.open();
    if (this.orders) {
      const works = this.mode.mission.view?.works;
      if (works?.length && this.orders.hidden) {
        this.orders.innerHTML = works.map(work => this.jobs.find(job => job.id === work.id)).map(orderSheet).join("");
        this.orders.hidden = false;
      }
      this.menu.main.querySelector("[data-resume]").focus({ preventScroll: true });
    }
  }
  close(escapeHeld = false) {
    if (this.mode.preparing || this.resumeBlocked) return;
    this.mode.paused = false;
    this.mode.combat.ai.audioView.hold(false);
    if (this.orders) for (const key of document.querySelectorAll("kbd[data-action-key]"))
      key.textContent = actionKey(key.dataset.actionKey);
    this.menu.close();
    this.mode.input.blur();
    // Re-locking under a held Esc can lose that lock and reopen the menu.
    this.mode.input.lockBlocked = escapeHeld;
    this.mode.input.active = !this.mode.player.dead;
  }
  dispose() {
    window.removeEventListener("keydown", this.key);
    window.removeEventListener("keyup", this.release, true);
    window.removeEventListener("blur", this.release);
    this.menu.dispose();
  }
}
