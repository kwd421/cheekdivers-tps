import { ITEMS } from "../../content/inventory/items.js";
import { CALLS, CALL_GROUPS } from "../../content/calls.js";
import { FIRE } from "../../content/simulation/burn.js";
import { mapFor } from "../../content/campaign/definitions.js";
import { rulesOf } from "../../content/games/rules-of.js";
import { READY_MEDIA } from "../../content/ready-media.js";
import { CASTS } from "../../rules/combat/call-casts.js";
import { beaconDelay } from "../../rules/simulation/grenade-rules.js";
import { choicesFor, gunStats, withCall } from "../../rules/simulation/loadout.js";
import { compatibleAmmo } from "../../rules/combat/ammunition.js";
import { callMark as mark } from "../combat/call-menu.js";
import { itemIcon, itemArt } from "../inventory/icons.js";

const arrow = { up: "↑", down: "↓", left: "←", right: "→" };
const stat = (name, value) => `<dt>${name}</dt><dd>${value}</dd>`;
const callIndex = slot => slot.startsWith("call") ? Number(slot.slice(4)) : -1;
const picked = (loadout, slot, index) => index >= 0 ? loadout?.calls[index] ?? null : loadout?.[slot] ?? null;
export const supportName = (kit, kind) => CALLS[kind].label ?? kit.callNames?.[kind] ?? CALLS[kind].name;
export const slotLabel = slot => ({ primary: "주 무기", sidearm: "보조 무기", grenade: "투척물" })[slot] ?? `지원 호출 ${callIndex(slot) + 1}`;

// Leave the side renders at their native resolution when fitting a gun.
function deckArt(kind) {
  const src = itemArt(kind);
  return src ? `<img alt="" src="${src}">` : itemIcon(kind);
}

function roundLabel(kind, grade) {
  const round = compatibleAmmo(kind)[grade.index];
  return `<em style="color:${grade.ink}">${round ? deckArt(round) : ""}${grade.name} · ${grade.armor}</em>`;
}

export function showSlot(game, button, slot, loadout) {
  const { kit } = game, index = callIndex(slot), kind = picked(loadout, slot, index);
  if (button.dataset.kind === String(kind)) return;
  const changed = button.dataset.kind != null;
  button.dataset.kind = kind;
  const art = index >= 0 ? mark : kit.deck ? deckArt : itemIcon;
  button.querySelector(".rr-art").innerHTML = kind ? art(kind) : "";
  button.classList.toggle("empty", !kind);
  const name = !kind ? "비움" : index >= 0 ? supportName(kit, kind) : ITEMS[kind].name;
  if (!kit.deck) { button.title = name; return; }
  if (changed && kind && button.closest(".mine") && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    button.querySelector(".rr-art").animate([
      { transform: "translateY(-13px) rotate(-6deg)", opacity: .34 },
      { transform: "translateY(2px) scale(1.06,.91)", offset: .34 },
      { transform: "translateY(-1px) scale(.99,1.035)", offset: .64 },
      { transform: "none" },
    ], { duration: 250, easing: "ease-out" });
  }
  const grade = index < 0 && game.rules.weaponRules.guns[kind]?.grade;
  button.querySelector("small").innerHTML = name + (grade ? roundLabel(kind, grade) : "");
  button.setAttribute("aria-label", slotLabel(slot) + " " + name);
}

// Show the order the player will actually get, including a swap or an empty slot.
function callTray(loadout, index, kind, kit) {
  const next = withCall(loadout, index, kind).calls;
  const old = kind && loadout.calls.indexOf(kind);
  const swap = old != null && old >= 0 && old !== index;
  return `<div class="rr-tray"><strong>${swap ? `${old + 1}번과 자리 교환` : "선택 후 배치"}</strong>
    <div>${next.map((id, i) => `<span class="${i === index ? "target" : id !== loadout.calls[i] ? "moved" : ""}">${id ? mark(id) : "–"}<small>${id ? supportName(kit, id) : "비움"}</small></span>`).join("")}</div></div>`;
}

function callDetail(kit, call, loadout, index, kind) {
  const tray = kit.deck ? callTray(loadout, index, kind, kit) : "";
  if (!kind) return "<h2>비움</h2>" + tray;
  const sentry = call.cover?.sentry, rearm = CALL_GROUPS[call.group]?.rearm;
  const entry = kit.deck && READY_MEDIA.support?.[kind];
  // The beacon's delay alone omits the aircraft's approach and the fall.
  const time = kit.deck && beaconDelay(call) + CASTS[call.cast].firstHit(call);
  const position = !entry || entry.image ? "center" : `${entry.frame % 3 * 50}% ${Math.floor(entry.frame / 3) * 100 / 3}%`;
  const photo = entry ? `<div class="rr-shot" style="background-image:url('${entry.image ?? READY_MEDIA.album}');background-position:${position}${entry.image ? ";background-size:cover" : ""}"></div>` : mark(kind);
  return `${photo}<h2>${supportName(kit, kind)}</h2>
    ${entry ? `<p class="rr-tactic">${entry.tip(call)}</p>` : ""}
    <p class="rr-arrows">${call.code.map(c => `<kbd>${arrow[c]}</kbd>`).join("")}</p><dl>` +
    (kit.deck ? stat(call.kind === "strike" ? "신호 후 첫 탄착" : "신호 후 도착", +time.toFixed(1) + "초") : "") +
    (sentry?.shell ? stat("사거리", `${sentry.minRange}–${sentry.range}m`) +
      stat("재장전", sentry.interval + (kit.deck ? "초" : "s")) + stat("폭발 반경", sentry.blast.radius + "m") : "") +
    (call.cooldown ? stat("재사용", call.cooldown + (kit.deck ? "초" : "s")) : "") +
    (call.uses ? stat("횟수", kit.deck ? call.uses + "회" : call.uses) : "") +
    (kit.deck && rearm ? stat("편대 재무장", rearm + "초") : "") + "</dl>" + tray;
}

function itemDetail(game, slot, kind, equipped) {
  const { kit, rules } = game, item = ITEMS[kind], gun = rules.weaponRules.guns[kind];
  const grade = gun?.grade;
  const image = `<div class="rr-big">${kit.deck ? deckArt(kind) : itemIcon(kind)}</div><h2>${item.name}</h2>`;
  if (slot === "grenade") {
    if (!kit.deck) return image;
    const frag = rules.grenadeRules;
    return image + "<dl>" + stat("휴대", kit.grenadeCount) +
      stat("착지 후 기폭", frag.fuseAfterLanding + "초") +
      (item.throwable === "fire" ? stat("화염 지속", FIRE.seconds + "초") : stat("폭발 피해", frag.damage)) + "</dl>";
  }
  const compare = kit.deck && kind !== equipped && gunStats(game, equipped);
  // Hold the art and all six scales still as focus crosses the equipped gun.
  const status = kit.deck ? `<span class="rr-against">${compare ? ITEMS[equipped].name + " 대비" : "장착 중"}</span>` : "";
  const gradeLine = grade || status ? `<p class="rr-grade">${grade ? roundLabel(kind, grade) : ""}${status}</p>` : "";
  const stats = gunStats(game, kind).map(({ name, text, share }, i) => {
    const prior = compare && compare[i], changed = prior && prior.text !== text;
    const trend = changed ? (share > prior.share ? "better" : share < prior.share ? "worse" : "") : "";
    const tick = changed ? `<u style="left:${prior.share * 100}%"></u>` : "";
    const old = changed ? `<s>${prior.text}</s>` : "";
    return `<div class="rr-stat ${trend}"><span>${name}</span><i><b style="width:${(share * 100).toFixed(1)}%"></b>${tick}</i><em>${old}${text}</em></div>`;
  }).join("");
  return image + gradeLine + stats;
}

// Only selecting an option writes the loadout. The hand and gun rack take a
// transient primary while the pointer or keyboard is inspecting a row.
export function equipmentOptions(game, picker, loadout, slot, preview, select) {
  const { kit } = game, index = callIndex(slot);
  const options = index >= 0 ? [...choicesFor(kit, slot), null] : choicesFor(kit, slot);
  const now = picked(loadout, slot, index);
  const list = picker.querySelector(".rr-list"), detail = picker.querySelector("aside");
  detail.classList.toggle("rr-support", !!kit.deck && index >= 0);
  const calls = kit.deck && index >= 0 ? rulesOf(mapFor(game.map)).calls ?? CALLS : CALLS;
  let viewed;
  list.className = `rr-list rr-list--${index >= 0 ? "call" : "gear"}`;
  const choices = options.map(kind => {
    const b = document.createElement("button");
    b.className = "rr-choice";
    b.dataset.kind = kind ?? "";
    b.setAttribute("aria-pressed", String(kind === now));
    b.innerHTML = kind === null ? "<span>비움</span>" : index >= 0 ? `${mark(kind)}<span>${supportName(kit, kind)}</span>` :
      `<span class="rr-art">${kit.deck ? deckArt(kind) : itemIcon(kind)}</span>${kit.deck ? "<span>" + ITEMS[kind].name + "</span>" : ""}`;
    b.onpointerenter = b.onfocus = e => {
      if (viewed === b) return;
      if (kit.deck) {
        viewed?.classList.remove("inspecting");
        b.classList.add("inspecting");
        if (slot === "primary") preview(kind);
      }
      viewed = b;
      if (kit.deck && e?.type === "pointerenter" && list.contains(document.activeElement)) b.focus({ preventScroll: true });
      detail.innerHTML = index >= 0 ? callDetail(kit, calls[kind], loadout, index, kind) : itemDetail(game, slot, kind, now);
    };
    b.onclick = e => select(kind, !e.detail);
    return b;
  });
  if (kit.deck) list.onkeydown = event => {
    const columns = index >= 0 ? 2 : 1, here = choices.indexOf(event.target);
    const by = { ArrowUp: -columns, ArrowDown: columns, ArrowLeft: -1, ArrowRight: 1 };
    if (here === -1 || !(event.code in by)) return;
    event.preventDefault();
    choices[(here + by[event.code] + choices.length) % choices.length].focus();
  };
  list.replaceChildren(...choices);
  if (kit.deck) picker.querySelector(".rr-apply").onclick = e => viewed.onclick(e);
  const current = choices[options.indexOf(now)] ?? choices[0];
  current.onfocus();
  return current;
}
