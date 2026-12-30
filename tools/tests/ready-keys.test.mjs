import { sortieReport } from "../../dist/js/rules/simulation/raid-players.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createMemoryStorage } from "../../dist/js/engine/platform/memory-storage.js";
import { initializeSettings, bind, actionKey } from "../../dist/js/rules/settings/settings.js";
import { LOADING_MEDIA } from "../../dist/js/content/loading-media.js";
import { ReadyStage } from "../../dist/js/view/game/ready-stage.js";
import { InputState } from "../../dist/js/engine/game/input-state.js";
import { SHOULDER_GAME } from "../../dist/js/content/games/shoulder.js";
import { readyRoom } from "../../dist/js/ui/game/ready-room.js";
import { GameMenu } from "../../dist/js/ui/game/game-menu.js";

// Only the captain's buttons and the page-level keyboard handlers are needed.
class Element {
  dataset = {};
  style = {};
  children = [];
  nodes = new Map();
  classList = { contains: name => this.className?.split(" ").includes(name) };
  append(...items) { this.children.push(...items); }
  click() { if (!this.disabled) this.onclick(); }
  contains() { return false; }
  insertBefore() {}
  insertAdjacentHTML() {}
  remove() {}
  setAttribute() {}
  querySelector(name) {
    if (!this.nodes.has(name)) this.nodes.set(name, new Element());
    return this.nodes.get(name);
  }
  querySelectorAll(selector) {
    if (selector === ".rr-card") return [this.querySelector(selector)];
    if (selector === "[data-slot]") return ["primary", "sidearm", "grenade"].map(slot => {
      const button = this.querySelector(slot);
      button.dataset.slot = slot;
      return button;
    });
    return [];
  }
}
function page() {
  initializeSettings(createMemoryStorage());
  globalThis.window = new EventTarget();
  globalThis.document = Object.assign(new EventTarget(), { body: new Element(), createElement: () => new Element(),
    exitPointerLock() { this.pointerLockElement = null; } });
  globalThis.innerWidth = 1600;
  globalThis.innerHeight = 900;
}
function press(code, options = {}, type = "keydown") {
  const event = Object.assign(new Event(type, { cancelable: true }), { code, ...options });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

test("deck bindings take Tab only for active controls and dispatch launch slots through the buttons", () => {
  page();
  const visits = [], stage = { near: { tab: "briefing" }, travel: (...args) => visits.push(args) };
  const kit = { deck: "갑판", missionCalls: [], callSlots: 0, factions: [], players: SHOULDER_GAME.kit.players };
  const room = readyRoom({ game: { kit }, stage, act: {} });
  const root = document.body.children.at(-1), floor = root.querySelector(".deck-floor");
  const picker = root.querySelector(".rr-card").children.find(c => c.className === "rr-players");
  assert.ok(picker);
  assert.deepEqual(picker.children.filter(c => c.textContent).map(c => c.textContent), ["우로스", "버터", "흑뉴아"]);
  document.pointerLockElement = floor;
  assert.equal(press("Tab"), true);
  assert.equal(document.pointerLockElement, null);
  assert.equal(press("Tab"), false);
  document.pointerLockElement = floor;
  bind("up", "Tab");
  assert.equal(press("Tab"), true);
  assert.equal(press("Tab", { repeat: true }), true);
  assert.equal(document.pointerLockElement, floor);
  assert.equal(room.input.isDown("KeyW"), true);
  room.input.endFrame();
  press("Tab", {}, "keyup");
  assert.equal(room.input.isDown("KeyW"), false);
  bind("interact", "Tab");
  press("Tab");
  assert.deepEqual(visits.pop(), ["briefing", undefined]);
  press("Enter");
  assert.deepEqual(visits.pop(), ["launch", undefined]);
  for (const [code, slot] of [["Digit1", "primary"], ["Digit2", "sidearm"], ["KeyG", "grenade"], ["Tab", "grenade"]]) {
    if (code === "Tab") bind("grenade", code);
    room.arrive("launch");
    assert.equal(press(code), true);
    assert.deepEqual(visits.pop(), ["gear", slot]);
  }
  room.arrive("launch");
  bind("grenade", "ArrowRight");
  const handled = Object.assign(new Event("keydown", { cancelable: true }), { code: "ArrowRight" });
  handled.preventDefault(); // A focused control already handled this arrow.
  window.dispatchEvent(handled);
  assert.equal(room.tab, "launch");
  root.querySelector(".rr-card").querySelector("primary").disabled = true;
  press("Digit1");
  assert.deepEqual(visits, []);
  room.close();
});

test("a rejected chord cannot donate its second key to a pending TPS binding", () => {
  page();
  const menu = new GameMenu({ items: [] });
  menu.panel.className += " flight-pause";
  menu.renderOptions = () => {};
  menu.capturing = "inventory";
  for (const mod of ["ctrlKey", "altKey", "metaKey"]) {
    assert.equal(press("KeyD", { [mod]: true }), true);
    assert.equal(press("KeyD", { repeat: true }), true);
    assert.equal(menu.capturing, "inventory");
    assert.equal(actionKey("right"), "D");
    assert.equal(actionKey("inventory"), "Tab");
  }
  press("KeyM");
  assert.equal(menu.capturing, null);
  assert.equal(actionKey("inventory"), "M");
  menu.dispose();
});

test("the loading film carries the number of riders released from the bridge", async () => {
  const file = async n => (await LOADING_MEDIA.flight(n)).split("/").pop();
  assert.equal(await file(), "loading-descent.mp4");
  assert.equal(await file(1), await file());
  for (const n of [2, 3, 4]) assert.equal(await file(n), `loading-descent-${n}.mp4`);
});

test("the deck report keeps seat order and unfinished work as each member leaves", () => {
  const works = [{ id: "mill", finish: 2, finishSeconds: 2 }, { id: "statue", finish: 1, finishSeconds: 4 }];
  const seats = ["extracted", undefined, undefined, "lost"].map((result, i) => ({
    mission: { works, clock: 4.4 + i }, result, disconnected: i === 2, combat: { takedowns: i || undefined },
  }));
  const first = sortieReport(seats);
  assert.deepEqual(first.members, [
    { result: "extracted", count: 0 }, { result: "field", count: 1 },
    { result: "left", count: 2 }, { result: "lost", count: 3 },
  ]);
  assert.deepEqual(first.objectives, [{ id: "mill", done: true }, { id: "statue", done: false }]);
  seats[1].result = "extracted"; seats[1].mission.clock = 99.8;
  assert.equal(sortieReport(seats).seconds, 99);
  assert.equal(sortieReport(seats).members[1].result, "extracted");
  assert.equal(first.members[1].result, "field");
  assert.equal(sortieReport([{ mission: { works: [] } }]), undefined);
});

test("deck sprint toggles once, clears on stop and releases velocity against the cabin wall", () => {
  const input = Object.assign(new InputState(), { active: true });
  const owner = { x: -6.31, z: 12.03, yaw: 0 };
  const stage = Object.assign(Object.create(ReadyStage.prototype), {
    owner, command: {}, velocity: { x: 0, z: 0 }, orbitYaw: 0,
  });
  const step = () => stage.walk(1 / 60, { walking: true, input });
  input.keyDown("KeyD");
  input.keyDown("ShiftLeft");
  step(); step();
  assert.equal(owner.sprintToggle, true);
  input.keyUp("KeyD");
  step();
  assert.equal(owner.sprintToggle, false);
  input.keyDown("KeyD");
  step();
  assert.equal(owner.sprintToggle, false, "holding Shift does not restart it");
  input.keyUp("ShiftLeft");
  input.keyDown("ShiftRight");
  input.keyUp("ShiftRight");
  step();
  assert.equal(owner.sprintToggle, true, "a whole Shift tap between draws is retained");
  for (let i = 0; i < 260; i++) step();
  assert.ok(owner.x > 7.19 && owner.speed < .001 && Math.abs(stage.velocity.x) < .001);
  const wall = owner.x;
  input.keyUp("KeyD");
  input.keyDown("KeyA");
  step();
  assert.ok(owner.x < wall, "reverse on the first step after hitting the wall");
});
