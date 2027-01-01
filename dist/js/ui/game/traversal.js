import { FIGHT, STRIKE, canHook, biting, timeLeft } from "../../content/anim/fishing.js";
import { EmoteWheel } from "./emote-wheel.js";
import { BubblePool } from "../story/speech-bubble.js";
import { setText, preparePrompt, setPrompt } from "../../engine/ui/core/dom.js";
import { PauseMenu } from "./pause-menu.js";
import { actionKey } from "../../rules/settings/settings.js";
import { IrisWipe } from "../../engine/game/iris-wipe.js";
import { mountMapSwitches } from "./map-switches.js";
// O opens a pocket guide in the free corner. The keycaps read the
// same bindings as the pause menu, including while driving.
function fieldHelp() {
  const key = id => `<kbd data-action-key="${id}">${actionKey(id)}</kbd>`;
  const pair = (id, label) => `<span>${key(id)}${label}</span>`;
  return `<summary>조작 안내 ${key("help")}</summary>
    <section><b>이동</b>
      <span>${["up","left","down","right"].map(key).join("")}이동</span>${pair("interact", "상호작용")}
      ${pair("sprint", "달리기 전환")}${pair("roll", "구르기")}${pair("crouch", "자세 낮추기")}${pair("inventory", "지도 열기 · 닫기")}
    </section><section><b>전투</b>
      <span><kbd>좌클릭</kbd>사격</span><span><kbd>우클릭</kbd>조준</span>
      ${pair("reload", "재장전")}${pair("shoulder", "어깨 전환")}${pair("grenade", "수류탄")}${pair("care", "회복")}
      ${pair("melee", "근접 공격")}${pair("cancel", "동작 취소")}
    </section><section><b>분대</b>
      <span class="call-code"><kbd>Ctrl</kbd>을 누른 채 방향키로 지원 호출</span>
      ${pair("emote", "감정 표현 · 휠로 전환")}${pair("whistle", "휘파람")}
    </section><section><b>차량</b>
      ${pair("interact", "승하차")}${pair("horn", "경적")}${pair("roll", "핸드브레이크")}${pair("shoulder", "정면 보기")}
    </section>`;
}

// The red-and-white float travels across the timing band once. After
// the strike the same track counts turns and the thin line counts down.
function lineMeter(hud) {
  const el = document.createElement("div");
  el.className = "reel-gauge";
  el.innerHTML = '<strong></strong><div><b></b><i></i></div><small></small>';
  const [title, track, timer] = el.children, [fill, bobber] = track.children;
  const at = t => 100*t/STRIKE.duration+"%";
  track.style.setProperty("--start",at(STRIKE.start));
  track.style.setProperty("--end",at(STRIKE.end));
  hud.append(el);
  return f => {
    el.hidden = !f;
    if (!f) return;
    const age = f.cast-f.bite, winding = f.hook>=0;
    el.classList.toggle("wind",winding);
    el.classList.toggle("now",!winding && canHook(age));
    if (winding) {
      const count = FIGHT[f.kind].turns;
      const label = f.wound===count ? "잡았다!" : f.wound+" / "+count;
      if (title.textContent!==label) title.textContent = label;
      const hit = f.wind;
      title.style.transform = "scale("+(1+.22*hit)+") rotate("+((f.wound%2 ? 1 : -1)*5*hit)+"deg)";
      track.style.transform = "scaleY("+(1+.36*hit)+")";
      fill.style.transform = "scaleX("+Math.min(1,f.spin/count)+")";
      timer.style.transform = "scaleX("+timeLeft(f)+")";
    } else {
      const label = canHook(age) ? "지금!" : age<STRIKE.start ? "물었다!" : "앗!";
      if (title.textContent!==label) title.textContent = label;
      bobber.style.transform = "translateX("+at(age)+")";
      title.style.transform = track.style.transform = "";
    }
  };
}

export const traversalUiMethods = {
  createTraversalHud(onExit) {
    const { map } = this;
    this.hud = document.createElement("section");
    this.hud.className = "traversal-hud ui-kit";
    this.hud.dataset.aimThrough = "";
    this.input.emotes = this.viewLifecycle.add(new EmoteWheel(
      () => this.input.active && !this.paused && !this.mission?.view?.tool &&
        !this.player.downed && !this.player.dead && !this.player.mounting && !this.player.fishing &&
        (!this.player.vehicle || this.player.vehicle.spec.walker) && !this.player.inventoryOpen,
      selected => this.input.pressed.add(selected.id),
      () => this.player.vehicle?.spec.walker?.gestures
    ));
    const help = fieldHelp();
    this.hud.innerHTML = `<details class="movement-panel">${help}<div class="stamina-track"><span></span></div><div class="movement-actions"><button data-action="sprint">달리기 고정</button><button data-action="crouch">자세 낮추기</button><button data-action="whistle">휘파람</button></div><small class="walk-status"></small></details><div class="interaction-prompt"></div><div class="walk-toast"></div>`;
    document.body.append(this.hud);
    this.promptElement = this.hud.querySelector(".interaction-prompt");
    this.toastElement = this.hud.querySelector(".walk-toast");
    this.helpElement = this.hud.querySelector(".movement-panel");
    if (this.thirdPerson) this.helpElement.classList.add("key-only");
    this.staminaElement = this.hud.querySelector(".stamina-track span");
    this.walkElement = this.hud.querySelector(".walk-status");
    this.sprintButton = this.hud.querySelector("[data-action=sprint]");
    this.crouchButton = this.hud.querySelector("[data-action=crouch]");
    preparePrompt(this.promptElement);
    this.bubbles = this.viewLifecycle.add(new BubblePool(this.render));
    this.sprintButton.onclick = () => this.sendRuleCommand("player.toggle", "sprintToggle");
    this.crouchButton.onclick = () => this.sendRuleCommand("player.toggle", "crouched");
    this.hud.querySelector("[data-action=whistle]").onclick = () =>
      this.sendRuleCommand("runtime.whistle");
    mountMapSwitches(this);
    this.pauseMenu = new PauseMenu(this, onExit);
    // Esc while the mouse is locked only releases the lock (the browser keeps
    // the key): treat that as the pause key.
    this.input.onLockLost = () => {
      if (this.paused || this.preparing || this.player.dead) return;
      if (this.mission.mapOpen) this.input.pressed.add("Escape");
      else this.pauseMenu.open();
    };
  },
  updateButtons() {
    this.sprintButton.classList.toggle("active", this.player.sprintToggle);
    this.crouchButton.classList.toggle("active", this.player.crouched);
  },
  promptView() {
    return {
      prompt: text => setPrompt(this.promptElement, text),
      message: text => setText(this.toastElement, text),
    };
  },
  helpView() {
    return {
      toggleHelp: () => {
        const help = this.helpElement;
        help.open = !help.open;
      },
    };
  },
  interactionView() {
    const focus = {}, stack = {}, mission = {};
    let lastLocal, lastMission, lastPrompt, lastKey, meter, fishing;
    return {
      interactions: ({ marks, pick, missionPrompt, inventoryPrompt, anchored, x, y, z }) => {
        // Follow the selected object through the shoulder camera. The
        // overhead view keeps its original stack at the first object.
        const picked = marks[pick];
        if (picked) {
          focus.id = picked.id; focus.x = picked.x; focus.y = picked.y; focus.z = picked.z;
          focus.label = picked.label;
          if (marks.length > 1) {
            stack.at = this.thirdPerson ? picked : marks[0]; stack.marks = marks; stack.pick = pick;
            focus.stack = stack;
          } else focus.stack = null;
        }
        if (missionPrompt?.includes("{interact}")) missionPrompt = missionPrompt.replace("{interact}", actionKey("interact"));
        if (anchored && missionPrompt) {
          mission.x = x; mission.y = y; mission.z = z;
          if (mission.text !== missionPrompt) {
            const keyed = /^(\S{1,6}) · (.+)$/.exec(missionPrompt);
            mission.text = missionPrompt;
            mission.label = keyed ? keyed[2] : missionPrompt;
            mission.key = keyed ? keyed[1] : "";
          }
        }
        // Mission interactions take priority. A nearby door or seat
        // must not claim the same key while the console has it.
        const interact = anchored && missionPrompt && mission.key === actionKey("interact");
        const worldMark = anchored && missionPrompt && (!this.thirdPerson || interact);
        this.combat.feedback.focus = picked && !(this.thirdPerson && interact) ? focus : null;
        this.combat.feedback.missionMark = worldMark ? mission : null;
        const screenMission = worldMark ? "" : missionPrompt, local = inventoryPrompt || "";
        // A guest's key binding can differ from the host's.
        const key = local.includes("{interact}") ? actionKey("interact") : "";
        const f = this.player?.fishing;
        if (f && f.pull<0 && (f.hook>=0 || biting(f))) {
          (meter ||= lineMeter(this.hud))(f);
          fishing = true;
        } else if (fishing) {
          meter(null);
          fishing = false;
        }
        if (lastMission === screenMission && lastLocal === local && lastKey === key && this.promptElement.dataset.prompt === lastPrompt) return;
        lastMission = screenMission;
        lastLocal = local;
        lastKey = key;
        const localPrompt = key ? local.replace("{interact}", key) : local;
        this.promptElement.classList.toggle("seated", Boolean(key || this.player?.fishing));
        lastPrompt = screenMission && localPrompt ? `${localPrompt}  /  ${screenMission}` : screenMission || localPrompt || "";
        setPrompt(this.promptElement, lastPrompt);
      },
    };
  },
  // The iris over a linked-door passage (share 0 open .. 1 shut), and the
  // camera carried across the jump so it does not glide over the map.
  passageView() {
    return {
      passage: (share) => {
        if (!share || this.thirdPerson) {
          this.passageIris?.dispose();
          this.passageIris = null;
          return;
        }
        this.passageIris ||= new IrisWipe(this.hud);
        this.passageIris.close(IrisWipe.full() * (1 - share), 0);
        this.passageIris.update(0, IrisWipe.anchor(this.render, this.player.root));
      },
      jump: (dx, dy, dz) => {
        for (const v of [this.aimFollowCamera.anchor, this.render.target]) {
          v.x += dx;
          v.y += dy;
          v.z += dz;
        }
      },
    };
  },
  statusView() {
    const last = {};
    return {
      status: (player) => {
        const position = this.player.root.position;
        if (last.stamina !== player.stamina) {
          last.stamina = player.stamina;
          this.staminaElement.style.width = player.stamina + "%";
        }
        const stance = player.rolling ? "구르는 중" : player.crouched ? "낮춘 자세" : player.sprinting ? "달리는 중" : "걷기";
        const x = Math.round(position.x * 10), y = Math.round(position.y * 10), z = Math.round(position.z * 10);
        if (last.stance === stance && last.x === x && last.y === y && last.z === z) return;
        last.stance = stance; last.x = x; last.y = y; last.z = z;
        setText(this.walkElement, `${stance} · ${position.x.toFixed(1)}, ${position.z.toFixed(1)} · 높이 ${position.y.toFixed(1)}m`);
      },
    };
  },
};
