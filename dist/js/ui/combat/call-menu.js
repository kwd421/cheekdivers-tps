import { contentText } from "../../content/pack.js";
import { READY_MEDIA } from "../../content/ready-media.js";
import { CALLS, EXTRACTION_CODE } from "../../content/calls.js";
import { setCooldownSweep, setText } from "../../engine/ui/core/dom.js";

const ARROW = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5 21.5 12.5H15.5V21.5H8.5V12.5H2.5Z"/></svg>';
const CALL_KINDS = Object.keys(CALLS);
const MAX_CODE = Math.max(EXTRACTION_CODE.length, ...Object.values(CALLS).map(c => c.code.length));
const ARROW_MARKUP = `<i class="call-arrow" data-warm-class="on">${ARROW}</i>`.repeat(MAX_CODE);

export const callMark = kind => {
  const { tone, path } = READY_MEDIA.calls[kind] ?? { tone: "supply", path: "" };
  return `<svg class="rr-mark rr-mark--${tone}" viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
};

export class CallMenu {
  constructor(menu, cooldownBox, art, portal = false, names = {}) {
    this.recovery = portal ? contentText("mission.recovery") : "";
    this.names = names;
    this.menu = menu;
    this.art = art;
    this.rows = [];
    this.cooldowns = new Map();
    if (portal) {
      const header = document.createElement("header");
      header.innerHTML = `<strong>지원 호출</strong><span><kbd>Ctrl</kbd> 누른 채 방향키</span>`;
      menu.append(header);
      this.heading = header.querySelector("strong");
    }
    this.notice = document.createElement("span");
    this.notice.className = "call-label";
    this.notice.hidden = true;
    cooldownBox.append(this.notice);
    for (let i = 0; i <= CALL_KINDS.length; i++) {
      const row = document.createElement("div");
      row.className = "call-row";
      row.innerHTML = '<span class="call-label" hidden></span><span class="call-icon">' +
        `<img src="${Object.values(art)[0]}" alt="">${portal ? callMark("") : ""}</span><span class="call-arrows">` +
        ARROW_MARKUP +
        '</span><b class="call-wait" hidden></b>';
      const [label, image, arrows, wait] = row.children;
      row.hidden = true;
      menu.append(row);
      this.rows.push({ row, label, image, symbol: image.querySelector("svg"), arrows: arrows.children, wait, seconds: 0 });
    }
    for (const kind of CALL_KINDS) {
      const el = document.createElement("div");
      el.className = "status-icon";
      el.dataset.kind = kind;
      const icon = art[CALLS[kind].weapon];
      if (portal && READY_MEDIA.calls[kind]) el.innerHTML = callMark(kind);
      else if (icon) el.innerHTML = `<img src="${icon}" alt="">`;
      else {
        const label = document.createElement("span");
        label.textContent = CALLS[kind].symbol;
        el.title = CALLS[kind].label;
        el.append(label);
      }
      el.append(document.createElement("i"));
      el.hidden = true;
      cooldownBox.append(el);
      setCooldownSweep(el, 0);
      this.cooldowns.set(kind, el);
    }
  }
  update({ open, rows, failing }, down, watching) {
    const team = rows.find(row => row.call.reinforce);
    // The reserve timer replenishes one ticket for the living squad.
    // During a wipe there is no pending drop after the last ticket.
    const refill = team?.cooldown && (!this.heading || !down || team.waiting);
    const show = !open && !!(watching || team?.rider || team?.waiting || refill);
    if (this.notice.hidden === show) this.notice.hidden = !show;
    if (show) {
      const text = watching ? `${watching} 관전 · ${this.recovery || "증원 대기 중"}` :
        team.rider ? (team.call.reinforce.dive ? "사도 강하 중" : "증원 포드 투하 중") :
        refill ? `${this.heading ? "증원 충전" : "증원까지"} ${Math.ceil(team.cooldown)}초` :
        down ? (this.recovery || "분대원 호출 대기 중") : `Ctrl  ·  증원 대기 ${team.waiting}명`;
      setText(this.notice, text);
    }
    if (this.menu.hidden === open) this.menu.hidden = !open;
    if (!open) return;
    // Only the authoritative match advances the highlighted step. A fresh
    // valid key also supersedes the short error animation immediately.
    const entered = this.heading && rows.some(row => row.matched > 0);
    this.menu.classList.toggle("fail", failing && !entered);
    if (this.heading) {
      this.menu.classList.toggle("selecting", entered);
      setText(this.heading, failing && !entered ? "다시 입력" : "지원 호출");
    }
    for (let i = 0; i < this.rows.length; i++) {
      const item = this.rows[i], value = rows[i];
      if (item.row.hidden === Boolean(value)) item.row.hidden = !value;
      if (!value) continue;
      if (item.row.dataset.kind !== value.kind) {
        item.row.dataset.kind = value.kind;
        // A row takes whichever call the raid lists there, so its picture is the call's.
        const picture = item.image.firstChild, icon = this.art[value.call.weapon];
        const symbol = item.symbol && READY_MEDIA.calls[value.kind];
        picture.hidden = !icon || !!symbol;
        if (icon && !symbol && picture.getAttribute("src") !== icon) picture.src = icon;
        if (item.symbol) {
          item.symbol.style.display = symbol ? "" : "none";
          if (symbol) {
            item.symbol.firstChild.setAttribute("d", symbol.path);
            item.symbol.setAttribute("class", "rr-mark rr-mark--" + symbol.tone);
          }
        }
        item.labelText = value.call.label ?? this.names[value.kind] ?? "";
        item.image.hidden = !symbol && !!item.labelText;
      }
      item.row.classList.toggle("off", !value.ready);
      if (this.heading) item.row.classList.toggle("candidate", value.matched > 0);
      const label = item.labelText;
      item.label.hidden = !label;
      if (label) setText(item.label, value.uses === undefined ? label : `${label} ×${value.uses}`);
      const seconds = Math.ceil(value.cooldown);
      if (item.seconds !== seconds) {
        item.seconds = seconds;
        item.wait.hidden = seconds <= 0;
        if (seconds > 0) setText(item.wait, this.heading ? `${seconds}초` : String(seconds));
      }
      for (let j = 0; j < item.arrows.length; j++) {
        const arrow = item.arrows[j], direction = value.call.code[j];
        arrow.hidden = !direction;
        if (direction && direction !== arrow.dataset.dir) arrow.dataset.dir = direction;
        arrow.classList.toggle("on", j < value.matched);
      }
    }
  }
  // cooldowns: kind -> the share of its wait (cooldown or its group's rearm) still left.
  updateCooldowns(cooldowns) {
    for (const el of this.cooldowns.values()) {
      const kind = el.dataset.kind, left = cooldowns.get(kind);
      const hidden = left === undefined;
      if (el.hidden !== hidden) el.hidden = hidden;
      if (!hidden) setCooldownSweep(el, 1 - left);
    }
  }
}
