import { InputState } from "../../engine/game/input-state.js";
import { rawCameraInput } from "../../view/game/tps-camera.js";
import { shapeOverlaps } from "../../engine/areas.js";
import { lockDuringGesture } from "../../engine/input/input.js";
import { stampRing, stampMark, stampPill } from "../combat/overlay-stamps.js";
import { DECK_STOPS, READY_MEDIA, sortiePair } from "../../content/ready-media.js";
import { mapFor } from "../../content/campaign/definitions.js";
import { equipmentOptions, showSlot, slotLabel, supportName } from "./ready-equipment.js";
import { warmFlight } from "./raid-preparation.js";
import { EmoteWheel } from "./emote-wheel.js";
import { actionKey, eventCode } from "../../rules/settings/settings.js";
import { callMark as mark } from "../combat/call-menu.js";
import { setText } from "../../engine/ui/core/dom.js";
import { bodyFitControl } from "./body-fit-control.js";
// Local actor first. The seat IDs and loadouts still belong to ready-flow.
const SEATS = 4, CODE = /^[A-Z0-9]{6}$/;
const GEAR = [["primary", "1", "weapon1"], ["sidearm", "2", "weapon2"], ["grenade", "G", "grenade"]];
const KEY_SLOTS = { Digit1: "primary", Digit2: "sidearm", KeyG: "grenade", KeyR: "call0" };
const stationName = tab => DECK_STOPS.find(stop => stop.tab === tab)?.name;
const seal = index => `<i class="flight-id" data-route="${index}">${index ? "B" : "A"}</i>`;
const photo = job => `<img alt="" src="${READY_MEDIA.jobs[job.id]}">`;
// The captain’s orders are the same sheet on the table and on the field.
export const orderSheet = (j, index) => `<section>
  <div class="rr-scene">${photo(j)}</div><h3>${seal(index)}${j.name}</h3>
  <ol>${j.steps.map(step => "<li>" + step + "</li>").join("")}</ol></section>`;

export function readyRoom({ game, stage, act }) {
  const { kit } = game;
  const el = document.createElement("section");
  const deck = kit.deck;
  el.className = deck ? "ready-room deck" : "ready-room";
  const button = (slot, key, kind) => `<button class="rr-slot rr-slot--${kind}" data-slot="${slot}"><span class="rr-art"></span>${deck ? "<small></small>" : ""}${key ? `<kbd>${key}</kbd>` : ""}</button>`;
  const card = i => `<article class="rr-card" data-seat="${i}" style="--c:${READY_MEDIA.colors[i]}">
    <div class="rr-window"></div><header>${deck ? '<button class="rr-person"><i></i><b></b><span></span></button>' : '<i></i><b></b>'}</header>
    ${deck ? `<div class="rr-console"><div class="rr-equipment"><h2>개인 장비</h2>` : ""}
    <div class="rr-gear">${GEAR.map(([slot, key, id]) => button(slot, deck ? actionKey(id) : key, slot === "primary" ? "wide" : "gear")).join("")}</div>
    ${deck ? "<h2>지원 호출</h2>" : ""}
    <div class="rr-mission">${kit.missionCalls.map(kind => `<span title="${supportName(kit, kind)}">${mark(kind)}${deck ? supportName(kit, kind) : ""}</span>`).join("")}</div>
    <div class="rr-calls">${Array.from({ length: kit.callSlots }, (_, n) => button(`call${n}`, "", "call")).join("")}</div>
    ${deck ? "</div>" : ""}
    <button class="rr-ready"><span></span><kbd>Enter</kbd></button>
    ${deck ? "</div>" : ""}
    ${!deck || !i ? '<button class="rr-invite"><em>＋</em><span>친구 초대</span></button>' : ""}</article>`;
  el.innerHTML = `<div class="rr-frame"><header class="rr-head">
      ${deck ? `<button class="rr-back" aria-label="뒤로 가기" title="뒤로 가기 (Esc)"><svg viewBox="0 0 24 24"><path d="M12 4l-8 8 8 8M4 12h17"/></svg></button>` : ""}
      <div class="rr-title"><h1></h1><p></p></div>
      <div class="rr-code"><p class="rr-status" role="status" aria-live="polite"></p><output aria-label="방 코드" hidden></output>
        ${deck ? '<button type="button" class="rr-copy" hidden>코드 복사</button>' : ""}
        <button type="button" class="rr-match">랜덤 매칭</button>
        <form><input aria-label="방 코드 6자리" name="code" maxlength="6" placeholder="방 코드" autocomplete="off" spellcheck="false"><button>참가</button></form></div></header>
    ${deck ? "" : '<nav class="rr-tabs" role="tablist"><button role="tab" data-tab="briefing">브리핑</button><button role="tab" data-tab="gear">장비</button></nav>'}
    <div class="rr-cards">${Array.from({ length: SEATS }, (_, i) => card(i)).join("")}<div class="rr-picker" hidden><div class="rr-list"></div><aside></aside></div></div>
    <div class="rr-briefing" hidden></div></div>
    ${deck ? "" : '<footer class="rr-keys"><span><kbd>Enter</kbd>준비</span><span><kbd>1</kbd><kbd>2</kbd><kbd>G</kbd>장비</span><span><kbd>R</kbd>지원 호출</span><span><kbd>Esc</kbd>뒤로</span></footer>'}`;
  const $ = s => el.querySelector(s), code = $("[name=code]");
  setText($("h1"), deck || mapFor(game.map).name);
  const cards = [...el.querySelectorAll(".rr-card")].map(root => ({ root, window: root.querySelector(".rr-window"),
    name: root.querySelector("header b"), ready: root.querySelector(".rr-ready"), readyText: root.querySelector(".rr-ready span"),
    slots: new Map([...root.querySelectorAll("[data-slot]")].map(b => [b.dataset.slot, b])) }));
  const picker = $(".rr-picker"), briefing = $(".rr-briefing");
  let state = null, tab = deck ? "walk" : "gear", picking = null, preview, currentJob, turn = 0;
  if (deck) {
    const mine = cards[0], rotate = mine.window;
    $(".rr-title p").setAttribute("aria-label", "탑승 인원");
    code.placeholder = "방 코드 6자리";
    code.onpaste = e => {
      const value = e.clipboardData?.getData("text").replace(/[\s-]/g, "").toUpperCase();
      if (!CODE.test(value)) return;
      e.preventDefault();
      code.value = value;
      clearHint();
    };
    for (const seat of cards) {
      seat.window.append(seat.root.querySelector("header"));
      const tag=seat.window.querySelector(".rr-person");
      const inspect=()=>cards.forEach(c=>c.root.classList.toggle("inspecting", c===seat));
      tag.onpointerenter=tag.onfocus=inspect;
      tag.onclick=()=>{inspect();tag.blur();};
    }
    $(".rr-code").insertBefore(mine.root.querySelector(".rr-invite"), $(".rr-match"));
    mine.root.querySelector(".rr-console").insertAdjacentHTML("afterbegin", `<button class="rr-route" data-tab="briefing">
      <span class="rr-heading"><b></b><em></em></span><span class="rr-pair"></span></button>
      <div class="rr-boarding"><strong></strong><span></span></div>`);
    picker.insertAdjacentHTML("afterbegin", '<div class="rr-pick-head"><strong></strong><button class="rr-apply">선택 <kbd>Enter</kbd></button><button class="rr-cancel">닫기 <kbd>Esc</kbd></button></div>');
    $(".rr-back").onclick = () => back();
    const copy = $(".rr-copy"), output = $(".rr-code output");
    copy.onclick = async () => {
      const room = output.textContent;
      if (!room) return;
      try {
        await navigator.clipboard.writeText(room);
        if (room === output.textContent) setText(copy, "복사 완료");
      } catch {
        window.getSelection().selectAllChildren(output);
        setText(copy, "직접 복사");
      }
      copy.blur();
    };
    $(".rr-cancel").onclick = e => openPicker(null, !e.detail);
    rotate.setAttribute("aria-label","드래그로 회전, 두 번 눌러 정면 보기");
    rotate.insertAdjacentHTML("beforeend", '<button class="rr-spin" title="대원 회전"><svg viewBox="0 0 36 26" aria-hidden="true"><path d="M13 6C-6 10 3 22 18 22S42 10 23 6M9 2l6 4-4 6"/></svg>회전</button>');
    $(".rr-spin").onclick = e => { turn += Math.PI / 4; if (e.detail) e.currentTarget.blur(); };
    rotate.onpointerdown = e => {
      if (tab!=="gear" || e.button !== 0 || e.target.closest("button")) return;
      rotate.setPointerCapture(e.pointerId);
      let x = e.clientX;
      rotate.onpointermove = ev => {
        if (ev.pointerId !== e.pointerId) return;
        turn += (ev.clientX - x) * .013;
        x = ev.clientX;
      };
    };
    rotate.onlostpointercapture = () => { rotate.onpointermove = null; };
    rotate.ondblclick = e => { if (!e.target.closest("button")) turn = 0; };
  }

  // Card zero always belongs to the local player, including guests.
  const looks = [], selectable = kit.players?.filter(p => !p.retired);
  let showFit;
  if (selectable?.length > 1) {
    const group = document.createElement("div");
    group.className = "rr-players";
    group.setAttribute("role", "group");
    group.setAttribute("aria-label", "캐릭터 선택");
    if (selectable.some(p => p.bodyFit)) showFit = bodyFitControl(group, selectable);
    for (const { id, name } of selectable) {
      const b = document.createElement("button");
      b.dataset.player = id;
      b.textContent = name;
      b.onclick = e => { turn = 0; act.pick("player", id); if (e.detail) b.blur(); };
      group.append(b);
      looks.push([b, id]);
    }
    (deck ? cards[0].root : cards[0].window).append(group);
  }
  const jobs = [];
  if (kit.jobs) {
    briefing.classList.add("rr-jobs");
    briefing.innerHTML = `<h2>${deck} 작전서 <span></span></h2>
      <div class="rr-options"></div><div class="rr-plan"></div>
      <div class="rr-factions"><b>적 진영</b></div>
      <button class="rr-return" data-tab="gear">장비로 돌아가기 <kbd>Esc</kbd></button>`;
    const options = $(".rr-options");
    for (const job of kit.jobs) {
      const b = document.createElement("button");
      b.className = "rr-job";
      b.dataset.job = job.id;
      b.innerHTML = '<strong></strong><span class="rr-task"></span>';
      b.querySelector("strong").textContent = job.name;
      b.querySelector(".rr-task").textContent = sortiePair(kit, job.id)[1]?.name ?? "";
      b.onclick = () => act.pick("job", job.id);
      options.append(b);
      jobs.push(b);
    }
    options.onkeydown = e => {
      const index = jobs.indexOf(e.target);
      if (index < 0 || !["ArrowUp", "ArrowDown"].includes(e.code)) return;
      e.preventDefault();
      jobs[(index + (e.code === "ArrowUp" ? -1 : 1) + jobs.length) % jobs.length].focus();
    };
  }
  const wheel = deck && new EmoteWheel(() => tab==="walk" && !stage.destination, item => stage.emote(item));
  const input = new InputState(), clearKeys = () => { input.reset(); if (deck) wheel.close(); };
  input.active = true;
  const keyUp = e => { const k=eventCode(e); input.keyUp(k); if (k==="EmoteWheel") wheel.close(true); };
  const stops = [], mates = [];
  let scale=1, floor, loose=false;
  const unlock = () => {loose=false;};
  const unlockedLook = () => {loose=tab==="walk";};
  const release = () => { unlock(); if (floor && document.pointerLockElement===floor) document.exitPointerLock(); };
  const look = () => { if (floor && !document.pointerLockElement && tab==="walk") lockDuringGesture(floor,rawCameraInput()); };
  function travel(next,slot) {
    release();
    clearKeys();
    if(tab!=="walk")switchTab("walk",false);
    stage.travel(next,slot);
    if(el.contains(document.activeElement))document.activeElement.blur();
  }
  function arrive(next,slot) {
    clearKeys();
    switchTab(next,false);
    if (slot) openPicker(slot);
  }
  const head={};
  function guide(stage) {
    if(tab!=="walk") return;
    const {render,near,owner,destination,seats}=stage;
    const place=(obj,pin,y,focus=false)=>{
      const at=render.worldUI.point(obj,pin.pos,y);
      let x=at.x/scale,v=at.y/scale;
      const width=innerWidth/scale, height=innerHeight/scale;
      if(!at.visible || x<35 || x>width-35 || v<100 || v>height-40) { pin.hidden=true;return; }
      if(focus)x=Math.min(x,width-166);
      if(pin.stop) {
        render.worldUI.point(owner,head,1.38);
        if(v>head.y/scale-121 && x>head.x/scale-(focus?262:135) && x<head.x/scale+135)
          x=Math.min(width-159,head.x/scale+135);
      }
      pin.hidden=false;
      const pos=Math.round(x)+"px "+Math.round(v)+"px";
      if(pin.at!==pos){pin.style.translate=pos;pin.at=pos;}
    };
    for (const pin of stops) {
      const s=pin.stop, focus=near===s && !destination;
      if(!focus && (destination || !shapeOverlaps(pin.reach,owner))) {
        pin.hidden=true;continue;
      }
      const ratio=Math.max(1,Math.ceil(scale*devicePixelRatio*1.25));
      if(focus!==pin.focused || pin.ratio!==ratio){
        pin.focused=focus;pin.ratio=ratio;pin.dataset.state=focus?"near":"";
        const c=pin.firstChild,ctx=c.getContext("2d");
        const w=focus?130:30;
        c.width=w*ratio;c.height=32*ratio;c.style.width=w*1.25+"px";
        ctx.scale(ratio,ratio);
        stampRing(ctx,ratio,15,16,.5);
        stampMark(ctx,ratio,15,16,focus,false);
        if(focus)stampPill(ctx,ratio,30,16,s.name,actionKey("interact"));
      }
      // The hatch surrounds us. Its rim can be behind the camera.
      place(focus && s.underfoot ? owner : s.marker,pin,0,focus);
    }
    for (let i=1;i<=mates.length;i++){
      const pin=mates[i-1],seat=seats[i];
      if(i>=state.players.length || !seat?.shown) {pin.hidden=true;continue;}
      place(seat.actor.root.position,pin,2.33);
    }
    $(".deck-wait").hidden=!!seats[0]?.shown;
  }
  if (deck) {
    el.insertAdjacentHTML("beforeend", `<div class="deck-floor"><div class="deck-wait">탑승 준비 중</div>
      </div><button class="deck-return">갑판으로 <kbd>Esc</kbd></button>`);
    floor=$(".deck-floor");
    $(".deck-return").onclick=()=>back();
    for (const stop of DECK_STOPS) {
      const b=document.createElement("button");
      b.className="deck-station";b.hidden=true;b.stop=stop;b.pos={};b.dataset.stop=stop.tab;
      b.reach={...stop,radius:stop.radius+2.15};
      b.setAttribute("aria-label",stop.name);
      b.append(document.createElement("canvas"));
      b.onclick=()=>travel(stop.tab);
      floor.append(b);stops.push(b);
    }
    for(let i=1;i<SEATS;i++) {
      const b=document.createElement("span");b.className="deck-mate";b.hidden=true;b.pos={};
      floor.append(b);mates.push(b);
    }
    document.addEventListener("pointerlockerror",unlockedLook);
    document.addEventListener("pointerlockchange",unlock);
    floor.onpointerdown=e=>{if(!e.button && !e.target.closest("button"))look();};
    floor.onmousemove=e=>{
      if(!wheel.active && (loose || document.pointerLockElement===floor) && tab==="walk")stage.orbit(e.movementX,e.movementY);
    };
    $(".rr-return").innerHTML="갑판으로 <kbd>Esc</kbd>";
    window.addEventListener("keyup",keyUp);window.addEventListener("blur",clearKeys);
    code.onfocus=clearKeys;
  }

  const factions = kit.factions.map(({ id, name }) => {
    const b = document.createElement("button");
    b.className = "rr-faction";
    b.textContent = name;
    b.onclick = () => act.faction(id);
    ($(".rr-factions") ?? briefing).append(b);
    return [b, id];
  });
  function openPicker(slot, restoreFocus = true) {
    if (!state || state.players[state.me].loadout.ready) return;
    const previous = picking;
    picking = slot;
    if (!slot) {
      picker.hidden = true;
      el.classList.remove("picking");
      render();
      if (previous && deck && restoreFocus) cards[0].slots.get(previous).focus({ preventScroll: true });
      return;
    }
    tab = "gear";
    if (deck) setText($(".rr-pick-head strong"), slotLabel(slot));
    const active = equipmentOptions(game, picker, state.players[state.me].loadout, slot,
      kind => { preview = kind; }, (kind, focus) => { act.pick(slot, kind); openPicker(null, focus); });
    picker.hidden = false;
    el.classList.add("picking");
    render();
    active.focus({ preventScroll: true });
  }
  function render() {
    if (!state) return;
    const { players, me, host, code: room, status } = state, mine = players[me].loadout;
    const faction = kit.factions.find(f => f.id === players[0].loadout?.faction) ?? kit.factions[0];
    if (jobs.length) {
      const pick = players[0].loadout?.job ?? kit.jobs[0].id;
      if (pick !== currentJob) {
        currentJob = pick;
        const pair = sortiePair(kit, pick);
        $(".rr-pair").innerHTML = pair.map((j, index) => `<span class="rr-stop">
          ${photo(j)}<strong>${seal(index)}${j.name}</strong></span>`).join("");
        $(".rr-plan").innerHTML = pair.map(orderSheet).join("");
      }
      setText($(".rr-heading b"), tab==="launch" ? faction.name+"  ·  두 임무 완수" : "적 진영 · " + faction.name);
      setText($(".rr-heading em"), "작전대로  ›");
      setText($(".rr-briefing h2 span"), !host ? "방장이 선택합니다" : mine.ready ? "준비 취소 후 변경" : "두 현장 완수 · 순서 자유");
      for (const b of jobs) {
        b.disabled = !host || mine.ready;
        b.setAttribute("aria-pressed", String(b.dataset.job === pick));
      }
    }
    setText($(".rr-title p"), deck ? players.length + " / " + SEATS : faction.name);
    if (deck) {
      setText($("h1"), tab==="launch" ? "출격 준비" : stationName(tab) ?? deck);
      const ready = players.filter(p => p.loadout?.ready && p.connected).length;
      setText($(".rr-boarding strong"), `준비 ${ready} / ${players.length}`);
      setText($(".rr-boarding span"), state.starting ? "강하 중" : "전원 준비 시 출격");
      if (tab!=="launch" || !cards.some((v,i)=>i<players.length && v.root.classList.contains("inspecting"))) cards[0].root.classList.add("inspecting");
      $(".rr-invite").hidden = !state.canInvite;
      $(".rr-copy").hidden = !room;
      if ($(".rr-code output").textContent !== room) setText($(".rr-copy"), "코드 복사");
      el.dataset.view=tab;
      const label = picking ? "닫기" : tab !== "walk" ? "갑판" : state.matching ? "매칭 취소" : !state.canInvite ? "방 나가기" : "뒤로";

      $(".rr-back").setAttribute("aria-label", label);
      $(".rr-back").title = label + " (Esc)";
      el.classList.toggle("briefing", tab === "briefing");
      el.classList.toggle("squad", players.length > 1);
    }
    for (const b of el.querySelectorAll("[role=tab]")) b.setAttribute("aria-selected", String(b.dataset.tab === tab));
    $(".rr-cards").hidden = tab !== "gear" && tab !== "launch";
    briefing.hidden = tab !== "briefing";
    // One's own card first, the others in their order.
    cards.forEach((view, i) => {
      const seat = (me + i) % players.length, player = players[seat], there = i < players.length;
      view.root.classList.toggle("none", !there);
      view.root.classList.toggle("mine", i === 0);
      if (!deck) view.root.querySelector(".rr-invite").hidden = there || !state.canInvite;
      if (!there) {view.root.classList.remove("inspecting");return;}
      if (deck && tab!=="launch" && i) view.root.classList.remove("inspecting");
      view.root.style.setProperty("--c", READY_MEDIA.colors[seat]);
      const { loadout } = player;
      const look = kit.players?.find(p => p.id === loadout?.player);
      const role = !i ? "나" : !seat ? "방장" : "";
      setText(view.name, deck ? [look?.name, role].filter(Boolean).join(" · ") : player.name);
      if (deck) setText(view.root.querySelector("header i"), String(seat + 1));
      if (deck) setText(view.root.querySelector(".rr-equipment h2"), tab!=="launch" ? "개인 장비" : !i ? "내 장비" : `${seat+1}번 ${look?.name ?? ""} 장비`);
      view.root.classList.toggle("ready", Boolean(loadout?.ready && (!deck || player.connected)));
      for (const [slot, b] of view.slots) {
        showSlot(game, b, slot, loadout);
        b.disabled = i !== 0 || mine.ready;
        b.classList.toggle("open", i === 0 && picking === slot);
      }
      view.ready.disabled = i !== 0 || Boolean(state.starting);
      if(deck && i){
        const pin=mates[i-1];
        pin.style.setProperty("--c",READY_MEDIA.colors[seat]);
        setText(pin,`${seat + 1}  ${view.name.textContent}` + (!player.connected ? " · 연결 중" : loadout?.ready ? " · 준비 완료" : ""));
      }
      setText(view.readyText, i === 0 ? (deck && tab === "gear" ? "강하구로 이동" : mine.ready ? "준비 취소" : deck && state.canInvite ? "출격하기" : deck ? "준비하기" : "준비") : player.failed ? "연결 실패"
        : !loadout || !player.connected ? "연결 중" : loadout.ready ? "준비 완료" : deck ? "준비 중" : "고르는 중");
      if (deck) setText(view.window.querySelector(".rr-person span"), i ? view.readyText.textContent : mine.ready ? "준비 완료" : "준비 중");
    });
    const output = $(".rr-code output");
    output.hidden = !room;
    setText(output, room ?? "");
    $(".rr-code form").hidden = Boolean(room) || !state.canInvite;
    const match = $(".rr-match");
    match.hidden = !state.canInvite && !state.matching;
    match.disabled = state.starting;
    match.classList.toggle("searching", Boolean(state.matching));
    setText(match, state.matching ? "매칭 취소" : deck ? "공개 매칭" : "랜덤 매칭");
    const progress = state.starting ? "출격 중" : players.length === 1 ? "대원 찾는 중" : "전원 준비 시 출격";
    const privateWait = deck && room && players.length === 1 && tab === "launch" ? "친구를 기다리는 중" : "";
    const hint = code.hasAttribute("aria-invalid") && state.canInvite ? "방 코드 6자리를 입력해 주세요" : "";
    setText($(".rr-status"), hint || status || (state.matching ? `${deck ? "" : "랜덤 매칭  "}${players.length}/${SEATS} · ${progress}` : privateWait));
    showFit?.(mine.player, mine.ready || Boolean(picking));
    for (const [b, id] of looks) {
      b.disabled = mine.ready || Boolean(picking);
      b.setAttribute("aria-pressed", String(id === mine.player));
    }
    for (const [b, id] of factions) {
      b.disabled = !host || mine.ready;
      b.setAttribute("aria-pressed", String(id === faction.id));
    }
  }
  function switchTab(next, restoreFocus = true) {
    if (picking) openPicker(null);
    if (deck && tab !== next) act.station?.(next);
    tab = next;
    render();
    if (deck && restoreFocus) (tab === "gear" ? $(".rr-route") : $(".rr-job[aria-pressed=true]:enabled") ?? $(".rr-return")).focus({ preventScroll: true });
  }
  function back() {
    if (picking) openPicker(null);
    else if(deck && tab!=="walk") switchTab("walk",false);
    else if(deck && stage.destination) stage.destination=null;
    else act.leave();
  }
  for (const b of el.querySelectorAll("[data-tab]")) b.onclick = e => {
    if(!deck)return switchTab(b.dataset.tab,!e.detail);
    if(tab==="briefing")switchTab("walk",false);
    else travel("briefing");
  };
  for (const [slot, b] of cards[0].slots) b.onclick = () => deck && tab==="launch" ? travel("gear",slot) : openPicker(picking === slot ? null : slot);
  cards[0].ready.onclick = () => {
    if (deck && tab!=="launch")return travel("launch");
    openPicker(null);act.ready();
  };
  $(".rr-match").onclick = e => {
    e.currentTarget.blur();
    openPicker(null);
    if (state.matching) act.leave();
    else act.match();
  };
  for (const b of el.querySelectorAll(".rr-invite")) b.onclick = () => act.invite();
  $(".rr-code form").onsubmit = e => {
    e.preventDefault();
    if (CODE.test(code.value)) return act.join(code.value);
    code.setAttribute("aria-invalid", "true");
    code.focus();
    render();
  };
  const clearHint = () => { if (code.hasAttribute("aria-invalid")) { code.removeAttribute("aria-invalid"); render(); } };
  code.onblur = clearHint;
  // The keys are the letters on a Korean keyboard too.
  code.onkeydown = e => {
    const letter = /^Key([A-Z])$/.exec(e.code)?.[1];
    if (!letter || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    code.setRangeText(letter, code.selectionStart, code.selectionEnd, "end");
    code.value = code.value.slice(0, 6);
    clearHint();
  };
  code.oninput = e => {
    if (e.isComposing) return;
    code.value = code.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
    clearHint();
  };
  code.oncompositionend = code.oninput;
  const key = e => {
    if (stage.returning || stage.departing) return;
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    if (e.target === code) { if (e.code === "Escape") code.blur(); return; }
    if (picking && ["Enter","NumpadEnter","Space"].includes(e.code)) return;
    const walk = deck && tab === "walk", k = deck ? eventCode(e) : e.code;
    const slot = (!deck || tab !== "briefing") && KEY_SLOTS[k];
    const move = walk && ["KeyW","KeyA","KeyS","KeyD","ArrowLeft","ArrowRight","ArrowDown","ArrowUp","ShiftLeft","ShiftRight"].includes(k);
    const action = slot || move || walk && (k === "KeyF" || k === "EmoteWheel");
    if (action) e.preventDefault(); // A rebound Tab must not walk focus, even on repeat.
    if (e.repeat) return;
    if (deck && wheel.active) { wheel.close(); if (e.code==="Escape") return; }
    if (deck && (e.code==="Escape" || e.code==="Tab" && !action) && (loose || document.pointerLockElement===floor)) {
      e.preventDefault();release();return;
    }
    if (e.code === "Escape") { e.preventDefault(); back(); return; }
    if (walk && k === "EmoteWheel") return wheel.open();
    if (move) { if (!input.keys.size) look(); input.keyDown(k); return; }
    if (walk && k === "KeyF" && stage.near) return travel(stage.near.tab);
    if (slot) return walk ? travel("gear", slot) : cards[0].slots.get(slot)?.click();
    if (e.code === "Enter" || e.code === "NumpadEnter") {
      if (tab === "briefing" || e.target.closest?.("button:not(.rr-ready)")) return;
      e.preventDefault();
      if (walk) travel("launch");
      else cards[0].ready.click();
    }
  };
  const fit = () => { scale = deck ? Math.min(innerWidth / 1400, innerHeight / 840) : Math.min(innerWidth / 1500, innerHeight / 980); el.style.zoom=String(scale); };
  fit();
  window.addEventListener("resize", fit);
  window.addEventListener("keydown", key);
  document.body.append(el);
  return {
    depart(leaving=true) {
      if (leaving) { warmFlight(this.crew); release(); clearKeys(); switchTab("launch",false); }
      el.inert=leaving;
      el.classList.toggle("departing",leaving);
    },
    get job(){return currentJob;}, get crew(){return state?.players.length ?? 1;}, get walking(){return tab==="walk";}, get tab(){return tab;}, get picking(){return !!picking;}, arrive, guide,
    input,
    retryJoin() { code.focus(); code.select(); },
    show(next) { state = next; if (state.players[state.me].loadout.ready && picking) { picking = null; picker.hidden = true; el.classList.remove("picking"); } render(); },
    // The stage's windows, a seat each in card order: where, what it holds, and dimmed or not.
    windows(seats) {
      if (!state || !deck && tab !== "gear") return [];
      return cards.map((view, i) => {
        const seat = i < state.players.length ? (state.me + i) % state.players.length : i;
        const player = state.players[seat];
        if (!deck && picking && i || deck && !player) return null;
        if (deck) {
          const busy = String(!seats[i]?.shown);
          if (view.window.getAttribute("aria-busy") !== busy) view.window.setAttribute("aria-busy", busy);
          const kind = !i && picking === "primary" ? preview : player.loadout?.primary ?? kit.primaries[0];
          return {seat,id:player.id,turn,player:player.loadout?.player,kind,ready:player.connected && player.loadout?.ready};
        }
        const rect = view.window.getBoundingClientRect();
        return { seat, rect, player: player?.loadout?.player,
          kind: player ? player.loadout?.primary ?? kit.primaries[0] : null };
      });
    },
    close() { release(); if (deck) wheel.dispose();
      document.removeEventListener("pointerlockerror",unlockedLook);document.removeEventListener("pointerlockchange",unlock);
      window.removeEventListener("keyup",keyUp);window.removeEventListener("blur",clearKeys); window.removeEventListener("resize", fit); window.removeEventListener("keydown", key); el.remove(); },
  };
}
