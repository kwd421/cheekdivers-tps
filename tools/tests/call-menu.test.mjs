import assert from "node:assert/strict";
import { test } from "node:test";
import { CallMenu } from "../../dist/js/ui/combat/call-menu.js";
import { READY_MEDIA } from "../../dist/js/content/ready-media.js";
import { SHOULDER_GAME } from "../../dist/js/content/games/shoulder.js";
import { rulesOf } from "../../dist/js/content/games/rules-of.js";
import { CASTS } from "../../dist/js/rules/combat/call-casts.js";
import { beaconDelay } from "../../dist/js/rules/simulation/grenade-rules.js";
import { defaultLoadout } from "../../dist/js/rules/simulation/loadout.js";
import { equipmentOptions } from "../../dist/js/ui/game/ready-equipment.js";

// Just enough of the page for the list: elements with attributes and children,
// and innerHTML read tag by tag.
class FakeElement {
  constructor(tag) { Object.assign(this, { tag, children: [], dataset: {}, attributes: {}, hidden: false, className: "" }); }
  classList = { toggle() {}, add() {}, remove() {} };
  style = { setProperty() {} };
  append(...nodes) { this.children.push(...nodes); }
  get firstChild() { return this.children[0]; }
  get firstElementChild() { return this.children[0]; }
  querySelector(tag) { return this.children.find(c => c.tag === tag) ?? null; }
  getAttribute(name) { return this.attributes[name] ?? null; }
  setAttribute(name, value) { this.attributes[name] = value; }
  getContext() { return new Proxy({}, { get: () => () => {}, set: () => true }); }
  get src() { return this.attributes.src; }
  set src(value) { this.attributes.src = value; }
  set innerHTML(html) {
    const open = [this];
    this.children = [];
    for (const [, close, tag, rest] of html.matchAll(/<(\/?)(\w+)([^>]*)>/g)) {
      if (close) { open.pop(); continue; }
      const element = new FakeElement(tag);
      for (const [, name, value] of rest.matchAll(/([\w-]+)="([^"]*)"/g)) element.attributes[name] = value;
      open.at(-1).append(element);
      if (tag !== "img" && !rest.endsWith("/")) open.push(element);
    }
  }
}
globalThis.document = { createElement: tag => new FakeElement(tag) };

test("deck previews show the actual first arrival, target and drop, without equipping on focus", () => {
  const panel = { classList: { toggle() {} } }, list = { replaceChildren(...rows) { this.rows = rows; } };
  const picker = { querySelector: sel => sel === "aside" ? panel : list };
  const kit = SHOULDER_GAME.kit, loadout = defaultLoadout(kit);
  equipmentOptions(SHOULDER_GAME, picker, loadout, "call0");
  const frames = new Set(), { calls } = rulesOf({ id: SHOULDER_GAME.map });
  for (const kind of kit.calls) {
    list.rows.find(row => row.dataset.kind === kind).onfocus();
    const frame = /background-position:([^"]+)/.exec(panel.innerHTML)?.[1];
    assert.ok(frame && !frames.has(frame), kind);
    frames.add(frame);
    assert.doesNotMatch(panel.innerHTML, /NaN|undefined/);
    const call = calls[kind], text = panel.innerHTML.replace(/<[^>]+>/g, " ");
    const shown = Number(/신호 후\s*[^\d]*([\d.]+)초/.exec(text)?.[1]);
    const arrival = beaconDelay(call) + CASTS[call.cast].firstHit(call);
    assert.ok(Math.abs(shown - arrival) <= .051, kind);
    assert.ok(text.includes(READY_MEDIA.support[kind].tip(call)), kind);
  }
  list.rows.at(-1).onfocus();
  assert.doesNotMatch(panel.innerHTML, /rr-shot/);
  assert.deepEqual(loadout, defaultLoadout(kit));
});

test("a downed player sees the spectator target until the pod takes over", () => {
  const list = new CallMenu(new FakeElement("div"), new FakeElement("div"), {}, true);
  const team = { call: { reinforce: true }, waiting: 1 };
  const state = { open: false, rows: [team] };
  list.update(state, true, "참가자 3");
  assert.equal(list.notice.hidden, false);
  assert.equal(list.notice.textContent, "참가자 3 관전 · 빵주에서 회복 중");
  team.waiting = 0;
  team.rider = true;
  list.update(state, true);
  assert.equal(list.notice.textContent, "증원 포드 투하 중");
  team.rider = false;
  team.cooldown = 103;
  list.update(state, true);
  assert.equal(list.notice.hidden, true);
  list.update(state, false);
  assert.equal(list.notice.textContent, "증원 충전 103초");
  team.cooldown = 0;
  list.update(state, false);
  assert.equal(list.notice.hidden, true);
});

test("flight menu reuses the deck marks, kit labels and remaining uses when a slot changes", () => {
  const menu = new FakeElement("div");
  const list = new CallMenu(menu, new FakeElement("div"), {}, true, { sionSnipe: "시온 저격" });
  const first = list.rows[0];
  for (const [kind, label, uses, expected] of [
    ["truckDrop", "무장 트럭", 2, "무장 트럭 ×2"], ["sionSnipe", undefined, undefined, "시온 저격"],
  ]) {
    list.update({ open: true, rows: [{ kind, call: { label, code: ["up"] }, ready: true, cooldown: 0, uses }] });
    assert.equal(first.label.textContent, expected);
    assert.equal(first.symbol.firstChild.getAttribute("d"), READY_MEDIA.calls[kind].path);
    assert.equal(first.image.hidden, false);
    assert.equal(first.image.firstChild.hidden, true);
  }
});

test("a row's picture is that of the call the raid lists there", () => {
  const art = { rifle: "rifle.png", cannon: "cannon.png" };
  const menu = new FakeElement("div"), list = new CallMenu(menu, new FakeElement("div"), art);
  const row = (kind, weapon) => ({ kind, call: { weapon, code: ["up", "down"] }, ready: true, cooldown: 0, matched: 0 });
  const draw = (...rows) => {
    list.update({ open: true, failing: false, rows });
    return menu.children.filter(row => !row.hidden).map(row => row.children[1].firstChild)
      .map(picture => picture.hidden ? "none" : picture.getAttribute("src"));
  };
  const shot = row("shot", "rifle"), blast = row("blast", "cannon"), bare = row("bare", "unpictured");
  assert.deepEqual(draw(blast, shot), ["cannon.png", "rifle.png"]);
  assert.deepEqual(draw(shot), ["rifle.png"], "the same row, given another call");
  assert.deepEqual(draw(bare), ["none"], "no other call's picture stands in");
  assert.deepEqual(draw(blast, bare), ["cannon.png", "none"]);
});
