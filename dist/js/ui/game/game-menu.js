import { GENERAL_SLIDERS, SHADOW_SIZES, FPS_CAPS, GRASS_DENSITIES, WATER_QUALITIES, GRAPHICS_PRESETS, RESERVED_CODES } from "../../content/settings/settings.js";
import { ACTIONS, resolutionsFor, resolutionHeight, screenResolution, presetOf, settings, updateSettings, bind, bindingOf, resetBindings,
  directLookEnabled, previewingDirectLook, selectDirectLook, actionKey } from "../../rules/settings/settings.js";
import { onSettingsChange, keyLabel, physicalCode } from "../../engine/core/settings.js";
import { DRIFT_FROM } from "../../content/world/vehicles.js";

const SOUND = [
  ["master", "전체"],
  ["effects", "효과음"],
  ["feedback", "타격음"],
  ["ambient", "환경음"],
  ["music", "전투 음악"],
];
const ON_OFF = [[false, "꺼짐"], [true, "켜짐"]];
const GENERAL = [
  ["cameraShake", "화면 흔들림"],
  ["motionSicknessRelief", "어지러움 완화"],
  ["physicsJiggle", "물리 흔들림"],
];
const choiceRow = (key, label, choices, current) =>
  `<div class="option-row"><span>${label}</span><span class="option-choice">${choices.map(([value, text]) =>
    `<button class="${value === current ? "active" : ""}" data-set="${key}" data-value='${JSON.stringify(value)}'>${text}</button>`).join("")}</span></div>`;
// Graphics rows, cheapest choice first: [settings key, label, [[value, text], ...]].
// Resolution lists the display's own and the standard ones below it.
const graphicsRows = (display) => {
  return [
    ["animeRealism", "화면 스타일", [[false, "기본"], [true, "애니메 리얼리즘"]]],
    ["resolution", "해상도", resolutionsFor(display).map(([w, h]) => [h, `${w}×${h}`])],
    ["autoQuality", "자동 품질", ON_OFF],
    ["simworker", "시뮬레이션 분리 (다음 출격)", ON_OFF],
    ["greybox", "그레이박스", [["map", "맵 기본값"], ...ON_OFF]],
    ["antialias", "안티앨리어싱", ON_OFF],
    ["shadowQuality", "그림자", Object.keys(SHADOW_SIZES).map((k) => [k, { off: "꺼짐", low: "낮음", medium: "보통", high: "높음" }[k]])],
    ["ambient", "주변 차폐(AO)", ON_OFF],
    ["bloom", "블룸", [[null, "스타일에 맞춤"], ...ON_OFF]],
    ["grass", "풀 밀도", GRASS_DENSITIES.map((d) => [d, Math.round(d * 100) + "%"])],
    ["grassBend", "풀 휘어짐", ON_OFF],
    ["waterQuality", "물 품질", WATER_QUALITIES.map(value => [value, PRESET_NAMES[value]])],
    ["fpsCap", "프레임 제한", FPS_CAPS.map((c) => [c, String(c)])],
    ["fps", "FPS 표시", ON_OFF],
  ];
};
const PRESET_NAMES = { low: "낮음", medium: "보통", high: "높음", custom: "사용자 지정" };
// Third person (settings.general.thirdPerson) is hidden while on trial: ?tps.
const TABS = [["general", "일반"], ["sound", "사운드"], ["graphics", "그래픽"], ["controls", "조작"]];
const FIELD_TABS = [["general", "시점"], ...TABS.slice(1), ["keys", "단축키"]];

// Esc menu card: a list of actions plus the shared options view
// Owners decide what pausing means.
export class GameMenu {
  // onReload: confirm, apply the settings callback, then save and reload.
  constructor({ eyebrow, title, items, onClose, onReload, haptics }) {
    this.onClose = onClose;
    this.onReload = onReload;
    this.haptics = haptics;
    this.panel = document.createElement("section");
    this.panel.className = "pause-menu ui-kit";
    this.panel.hidden = true;
    this.panel.innerHTML = `<div class="pause-card ui-panel ui-roomy"><div class="eyebrow">${eyebrow}</div><h1>${title}</h1><p class="menu-note"></p><div class="menu-main"></div><div class="menu-options" hidden></div><small role="status"></small></div>`;
    document.body.append(this.panel);
    this.main = this.panel.querySelector(".menu-main");
    this.optionsView = this.panel.querySelector(".menu-options");
    this.counted = [];
    for (const item of [...items, { label: "옵션", data: "options", action: () => this.showOptions(true) }]) {
      const button = document.createElement("button");
      button.textContent = item.label;
      // data-* hooks: the AI lab hides or relabels individual entries.
      if (item.data) button.dataset[item.data] = "";
      button.onclick = item.action;
      // count(): a number beside the label (display font), refreshed on open; 0 disables it.
      if (item.count) { button.append(Object.assign(document.createElement("span"), { className: "menu-count" })); this.counted.push([button, item.count]); }
      // The first entry (resume) is the call to action.
      if (!this.main.children.length) button.className = "ui-primary";
      this.main.append(button);
    }
    this.tab = "general";
    this.capturing = null;
    this.dragging = false;
    this.unsubscribe = onSettingsChange(() => { if (this.inOptions && !this.dragging) this.renderOptions(); });
    this.unsubscribeHaptics = haptics?.onChange(() => {
      if (this.opened && this.inOptions && this.tab === "controls") this.renderOptions();
    });
    // Capture phase: a key being bound must not also reach the game or menus.
    this.captureKey = (e) => {
      if (!this.capturing) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.repeat) return;
      const action = this.capturing;
      this.capturing = null;
      const code = physicalCode(e);
      if (this.panel.classList.contains("flight-pause") && (e.ctrlKey || e.altKey || e.metaKey || /^(Control|Alt|Meta)/.test(code))) {
        this.status(e.ctrlKey || code?.startsWith("Control") ? "Ctrl은 지원 호출에 쓰여요. Ctrl을 떼고 다시 눌러 주세요." : "조합 키를 떼고 한 키만 눌러 주세요.");
        this.capturing = action;
        this.renderOptions();
        return;
      }
      this.status("");
      if (code && !RESERVED_CODES.has(code)) bind(action, code);
      else this.renderOptions();
    };
    window.addEventListener("keydown", this.captureKey, true);
  }
  get opened() {
    return !this.panel.hidden;
  }
  get inOptions() {
    return !this.optionsView.hidden;
  }
  open() {
    for (const [button, count] of this.counted) {
      const value = count();
      button.lastChild.textContent = String(value);
      button.disabled = !value;
    }
    this.showOptions(false);
    this.status("");
    this.panel.hidden = false;
  }
  close() {
    this.capturing = null;
    this.panel.hidden = true;
    this.onClose?.();
  }
  status(text) {
    this.panel.querySelector("[role=status]").textContent = text;
  }
  showOptions(on) {
    this.capturing = null;
    this.confirmation?.click();
    this.main.hidden = on;
    this.optionsView.hidden = !on;
    if (on) this.renderOptions();
    if (this.opened && this.panel.classList.contains("flight-pause")) {
      this.panel.querySelector(on ? "[data-tab].active" : "[data-options]").focus({ preventScroll: true });
    }
  }

  // Esc takes the same single step as the visible Cancel / Back button.
  back() {
    const button = this.confirmation ?? (this.inOptions && this.optionsView.querySelector("[data-back]"));
    if (!button) return false;
    button.click();
    return true;
  }


  renderOptions() {
    const v = this.optionsView, g = settings.graphics;
    // Changing a setting rebuilds the controls. Keep the same row in reach
    // and restore keyboard focus without scrolling the whole menu.
    const previous = v.querySelector(".option-body");
    const sameTab = previous?.dataset.page === this.tab;
    const scroll = sameTab ? previous.scrollTop : 0;
    const focus = sameTab && previous.contains(document.activeElement)
      ? [...previous.querySelectorAll("button,select,input")].indexOf(document.activeElement) : -1;
    const field = this.panel.classList.contains("flight-pause");
    const shown = !field && this.tab === "keys" ? "controls" : this.tab;
    const tabs = (field ? FIELD_TABS : TABS).map(([id, label]) =>
      `<button class="${id === shown ? "active" : ""}" data-tab="${id}">${label}</button>`).join("");
    const direct = directLookEnabled(), preview = previewingDirectLook();
    const cameraSliders = () => Object.entries(GENERAL_SLIDERS)
      .filter(([, spec]) => (!spec.fieldOnly || field) && (spec.direct == null || spec.direct === direct))
      .map(([key, { label, min, max, step, show }]) =>
        `<label class="option-row">${field ? label.replace(/^3인칭 /, "") : label}<input type="range" min="${min}" max="${max}" step="${step}" value="${settings.general[key]}" data-general="${key}"><output>${show(settings.general[key])}</output></label>`).join("");
    let body = "";
    if (this.tab === "general" && field)
      body = cameraSliders() +
        choiceRow("cameraShake", '화면 흔들림<small class="effect">끄면 사격·폭발·착지의 흔들림이 모두 멈춰요.</small>', ON_OFF, settings.general.cameraShake) +
        choiceRow("motionSicknessRelief", '어지러움 완화<small class="effect">흔들림을 80% 줄이고 주행 중 시야각을 고정해요.</small>', ON_OFF, settings.general.motionSicknessRelief);
    else if (this.tab === "general")
      body = GENERAL.map(([key, label]) => choiceRow(key, label, ON_OFF, settings.general[key])).join("");
    else if (this.tab === "controls") {
      // The sliders' values live in settings.general (saved there before the tab moved).
      body = this.hapticsRow() +
        choiceRow("tpsDirect", preview ? "3인칭 마우스 · 체험 중" : "3인칭 마우스",
          [[true, preview ? "직접 회전 저장" : "직접 회전"], [false, "기존 설정"]], direct) +
        (field ? "" : cameraSliders());
      if (!direct) body +=
        choiceRow("tpsRaw", "3인칭 마우스 입력", [[true, "원시 입력"], [false, "시스템"]], settings.controls.tpsRaw) +
        choiceRow("tpsSmooth", "미세 회전 보정", [["auto", "자동 (Mac)"], ...ON_OFF], settings.controls.tpsSmooth);
      const roll = actionKey("roll");
      body += `<p>시속 ${Math.round(DRIFT_FROM * 3.6)}km부터 좌우 조향 중 ${roll}로 드리프트 · 직진 중 ${roll}로 제동</p>`;
      if (!field) body += "<button data-keys>단축키</button>";
    }
    else if (this.tab === "sound")
      body = SOUND.map(([key, label]) => {
        const value = Math.round(settings.sound[key] * 100);
        return `<label class="option-row">${label}<input type="range" min="0" max="100" step="5" value="${value}" data-sound="${key}"><output>${value}</output></label>`;
      }).join("") + "<p>3인칭 교전 중 YouTube로 재생합니다. 전투 음악을 0으로 설정하면 꺼집니다.</p>";
    else if (this.tab === "graphics") {
      const brightness = Math.round(g.brightness * 100), display = screenResolution(), preset = presetOf(g, display);
      body = `<div class="option-row"><span>품질 프리셋</span><select data-preset>${Object.keys(GRAPHICS_PRESETS).map((id) =>
          `<option value="${id}" ${id === preset ? "selected" : ""}>${PRESET_NAMES[id]}</option>`).join("")}${preset === "custom" ? `<option selected disabled>${PRESET_NAMES.custom}</option>` : ""}</select></div>` +
        `<div class="option-row"><span>화면</span><span class="option-choice"><button class="${document.fullscreenElement ? "" : "active"}" data-screen="window">창</button><button class="${document.fullscreenElement ? "active" : ""}" data-screen="full">전체 화면</button></span></div>` +
        // Resolution and three or more choices: a dropdown; on/off: buttons.
        graphicsRows(display).map(([key, label, choices]) =>
        key === "resolution" || choices.length > 2
          ? `<div class="option-row"><span>${label}</span><select data-select="${key}">${choices.map(([value, text]) =>
            `<option value='${JSON.stringify(value)}' ${value === (key === "resolution" ? resolutionHeight(g[key], display) : g[key]) ? "selected" : ""}>${text}</option>`).join("")}</select></div>`
          : choiceRow(key, label, choices, g[key])).join("") +
        `<label class="option-row">밝기<input type="range" min="70" max="140" step="5" value="${brightness}" data-brightness><output>${brightness}</output></label>`;
    }
    else
      body = `<div class="option-keys">${ACTIONS.map((a) => {
        const waiting = this.capturing === a.id, custom = bindingOf(a) !== a.code;
        return `<div class="option-row">${a.label}<button class="option-key${waiting ? " waiting" : ""}${custom ? " custom" : ""}" data-bind="${a.id}">${waiting ? "키 입력" : keyLabel(bindingOf(a))}</button></div>`;
      }).join("")}</div><button data-reset-keys>기본값</button>`;
    v.innerHTML = `<div class="option-tabs">${tabs}</div><div class="option-body" data-page="${this.tab}">${body}</div><button data-back>뒤로</button>`;
    const page = v.querySelector(".option-body");
    page.scrollTop = scroll;
    if (focus >= 0) page.querySelectorAll("button,select,input")[focus]?.focus({ preventScroll: true });
    v.querySelectorAll("[data-tab]").forEach((b) => (b.onclick = () => {
      this.tab = b.dataset.tab;
      this.capturing = null;
      if (field) this.status("");
      this.renderOptions();
      v.querySelector("[data-tab].active").focus({ preventScroll: true });
    }));
    v.querySelectorAll("[data-sound]").forEach((input) => (input.oninput = () => {
      input.nextElementSibling.textContent = input.value;
      // Live while dragging; no re-render, so the slider keeps its grab.
      this.dragging = true;
      updateSettings((s) => { s.sound[input.dataset.sound] = Number(input.value) / 100; });
      this.dragging = false;
    }));
    v.querySelectorAll("[data-general]").forEach((input) => (input.oninput = () => {
      const key = input.dataset.general, value = Number(input.value);
      input.nextElementSibling.textContent = GENERAL_SLIDERS[key].show(value);
      this.dragging = true;
      updateSettings((s) => { s.general[key] = value; });
      this.dragging = false;
    }));
    v.querySelectorAll("[data-set]").forEach((b) => (b.onclick = () => {
      const key = b.dataset.set, value = JSON.parse(b.dataset.value);
      if (key === "tpsDirect") {
        selectDirectLook(value);
        // Once the player chooses, a reload should honour that choice.
        const url = new URL(location.href);
        if (url.searchParams.get("look") === "direct") {
          url.searchParams.delete("look");
          history.replaceState(history.state, "", url);
        }
      } else updateSettings((s) => { s[this.tab][key] = value; });
    }));
    // Fullscreen needs this click's user gesture; Esc is locked (Chrome) so
    // it still opens the menu, and a held Esc leaves fullscreen. WASD too, so
    // Ctrl+W (a support call's up) reaches the game, not the tab.
    v.querySelectorAll("[data-screen]").forEach((b) => (b.onclick = async () => {
      try {
        if (b.dataset.screen === "full" && !document.fullscreenElement) {
          await document.documentElement.requestFullscreen();
          await navigator.keyboard?.lock?.(["Escape", "KeyW", "KeyA", "KeyS", "KeyD"]);
        } else if (b.dataset.screen === "window" && document.fullscreenElement) await document.exitFullscreen();
      } catch {}
      this.renderOptions();
    }));
    v.querySelectorAll("[data-select]").forEach((select) => (select.onchange = () => {
      updateSettings((s) => { s.graphics[select.dataset.select] = JSON.parse(select.value); });
    }));
    v.querySelector("[data-preset]")?.addEventListener("change", (e) => {
      updateSettings((s) => Object.assign(s.graphics, GRAPHICS_PRESETS[e.target.value]));
    });
    v.querySelector("[data-brightness]")?.addEventListener("input", (e) => {
      e.target.nextElementSibling.textContent = e.target.value;
      this.dragging = true;
      updateSettings((s) => { s.graphics.brightness = Number(e.target.value) / 100; });
      this.dragging = false;
    });
    v.querySelectorAll("[data-bind]").forEach((b) => (b.onclick = () => { this.capturing = b.dataset.bind; this.renderOptions(); }));
    v.querySelector("[data-reset-keys]")?.addEventListener("click", () => resetBindings());
    v.querySelector("[data-pad-connect]")?.addEventListener("click", () => {
      if (!this.haptics.enabled) updateSettings(s => { s.controls.gamepadHaptics = true; });
      void this.haptics.requestConnection();
    });
    v.querySelector("[data-pad-off]")?.addEventListener("click", () => {
      updateSettings(s => { s.controls.gamepadHaptics = false; });
    });
    v.querySelector("[data-keys]")?.addEventListener("click", () => { this.tab = "keys"; this.renderOptions(); });
    // From the key bindings, back returns to Controls.
    v.querySelector("[data-back]").onclick = () => {
      if (field) this.status("");
      if (!field && this.tab === "keys") { this.tab = "controls"; this.capturing = null; this.renderOptions(); }
      else this.showOptions(false);
    };
  }
  hapticsRow() {
    const pad = this.haptics;
    if (!pad?.supported) return "";
    const connection = pad.transport === "usb" ? "USB" : pad.transport === "bluetooth" ? "Bluetooth" : "";
    const status = !pad.enabled ? "꺼짐" : connection || (pad.connecting ? "연결 중" :
      pad.rumbleAvailable ? "기본 진동" : "패드 버튼을 누르십시오.");
    const connect = !pad.enabled || (pad.hid && !connection)
      ? `<button data-pad-connect ${pad.connecting ? "disabled" : ""}>${pad.hid ? "연결" : "켜기"}</button>` : "";
    const off = pad.enabled ? "<button data-pad-off>끄기</button>" : "";
    return `<div class="option-row"><span>DualSense 햅틱 <small aria-live="polite">${status}</small></span><span class="option-choice">${connect}${off}</span></div>`;
  }
  confirmReload(apply, message, label = "새로고침") {
    if (this.confirmation) return;
    const box = document.createElement("div");
    box.className = "menu-confirm";
    box.innerHTML = `<div role="alertdialog" aria-modal="true" aria-label="${message}"><p>${message}</p><button data-yes>${label}</button><button data-no>취소</button></div>`;
    const focus = document.activeElement;
    this.main.inert = this.optionsView.inert = true;
    const cancel = this.confirmation = box.querySelector("[data-no]");
    cancel.onclick = () => {
      box.remove();
      this.main.inert = this.optionsView.inert = false;
      this.confirmation = null;
      focus?.focus({ preventScroll: true });
    };
    box.querySelector("[data-yes]").onclick = () => { cancel.click(); apply(); };
    this.panel.querySelector(".pause-card").append(box);
    cancel.focus({ preventScroll: true });
  }
  dispose() {
    this.unsubscribe();
    this.unsubscribeHaptics?.();
    window.removeEventListener("keydown", this.captureKey, true);
    this.panel.remove();
  }
}
