import assert from "node:assert/strict";
import { test } from "node:test";
import { BattleMusic } from "../../dist/js/view/audio/battle-music.js";
import { settings } from "../../dist/js/rules/settings/settings.js";
import { SHOULDER_GAME } from "../../dist/js/content/games/shoulder.js";

test("encounters play one visible track, pause locally, fade from PLAYING and keep the track on recontact", async t => {
  const sound = { ...settings.sound }, calls = [], scripts = [];
  const mode = { zoneActive: true, player: {}, input: {}, helpElement: {}, ai: { audioView: { noiseRandom: () => .5 } } };
  const element = () => ({ style: {}, append() {}, prepend() {}, remove() {}, setAttribute() {} });
  const doc = Object.assign(new EventTarget(), { body: element(), head: { append: s => scripts.push(s) }, createElement: element });
  const globals = { window: new EventTarget(), document: doc, location: { origin: "https://game.test" }, innerWidth: 1200, innerHeight: 720 };
  Object.assign(globalThis, globals);
  let player, events, tail;
  t.mock.method(globalThis, "setInterval", fn => { tail = fn; });
  t.after(() => {
    Object.assign(settings.sound, sound);
    for (const name of Object.keys(globals)) delete globalThis[name];
  });
  settings.sound.music = 0;
  const music = new BattleMusic(mode, SHOULDER_GAME.battleMusic);
  music.update(1);
  mode.player.inBattle = true;
  settings.sound.music = 0; music.update(1);
  settings.sound.master = 0; settings.sound.music = .35; music.update(1);
  assert.equal(scripts.length, 0);
  settings.sound.master = .8; music.update(.1); music.update(2);
  assert.equal(scripts.length, 1);
  window.devicePixelRatio = 2;
  window.dispatchEvent(new Event("resize"));
  assert.equal(music.panel.style.transform, "scale(0.5)");
  window.devicePixelRatio = 1;
  window.dispatchEvent(new Event("resize"));
  assert.equal(music.panel.style.transform, "scale(1)");
  window.YT = { Player: class {
    constructor(frame, options) {
      assert.equal(new URL(frame.src).host, "www.youtube-nocookie.com");
      assert.equal(new URL(frame.src).pathname, "/embed/QrftIio3xkY");
      assert.ok(!new URL(frame.src).searchParams.has("start"));
      events = options.events; player = this;
    }
    setVolume(n) { calls.push(n); }
    loadVideoById(track) { assert.equal(music.panel.hidden, false); calls.push(track); }
    playVideo() { calls.push("play"); }
    pauseVideo() { calls.push("pause"); }
    stopVideo() { calls.push("stop"); }
    destroy() { calls.push("destroy"); }
  } };
  window.onYouTubeIframeAPIReady();
  await Promise.resolve();
  events.onReady({ target: player });
  const track = { videoId: "QrftIio3xkY" };
  events.onAutoplayBlocked(); music.update(5);
  assert.deepEqual(calls, [0, "play"]);
  const state = data => events.onStateChange({ data });
  state(1); music.update(.75); music.update(.75);
  assert.deepEqual(calls.slice(-2), [14, 28]);
  const count = calls.length;
  for (let i = 0; i < 240; i++) music.update(1 / 60);
  assert.equal(calls.length, count);
  let reserved;
  mode.mission = { mapOpen: true, view: { roundMap: { fit: top => { reserved = top; } } } }; music.update(.1);
  assert.equal(music.panel.hidden, true);
  assert.equal(reserved, 0);
  globalThis.innerHeight = 768;
  window.dispatchEvent(new Event("resize"));
  assert.equal(music.panel.hidden, false);
  assert.ok(reserved > 236 && reserved < 320);
  globalThis.innerHeight = 720;
  window.dispatchEvent(new Event("resize"));
  mode.mission.mapOpen = false; music.update(.1);
  assert.equal(music.panel.hidden, false);
  state(0);
  assert.deepEqual(calls.slice(-2), [0, track]);
  state(1); music.update(.01);
  mode.player.inBattle = false;
  music.update(5); assert.equal(calls.at(-1), 28);
  music.update(1.25); assert.equal(calls.at(-1), 14);
  mode.player.inBattle = true; music.update(.75); assert.equal(calls.at(-1), 28);
  for (const [target, key] of [[mode, "paused"], [doc, "hidden"]]) {
    target[key] = true; music.sync(); music.update(9);
    assert.equal(music.panel.hidden, true);
    assert.deepEqual(calls.slice(-2), [0, "pause"]);
    target[key] = false; music.sync(); assert.deepEqual(calls.slice(-2), [0, "play"]); state(1);
  }
  mode.player.inBattle = false; music.update(5); music.update(2.5);
  assert.equal(calls.at(-1), "stop"); assert.equal(music.panel.hidden, true);
  mode.ai.audioView.noiseRandom = () => 0;
  mode.player.inBattle = true; music.update(.2);
  assert.equal(calls.at(-1).videoId, "HNeR44LeCzs");
  state(1); state(2);
  mode.paused = true; music.sync(); mode.paused = false; music.sync();
  assert.equal(calls.at(-1), "pause");
  state(1); music.update(1.5);
  mode.coop = { waiting: {} }; music.update(.1);
  for (let i = 0; i < 5; i++) tail();
  assert.deepEqual(calls.slice(-3), [6, 0, "destroy"]);
  assert.equal(scripts.length, 1);
  mode.coop = null; mode.ai.audioView.noiseRandom = () => .5;
  mode.player.inBattle = false;
  const before = calls.length;
  const stalled = new BattleMusic(mode, SHOULDER_GAME.battleMusic);
  await Promise.resolve(); events.onReady({ target: player });
  stalled.update(20);
  assert.equal(stalled.panel.hidden, true);
  assert.equal(calls.length, before, "no player commands while preparing or unspotted");
  mode.player.inBattle = true;
  stalled.update(.1);
  assert.equal(stalled.panel.hidden, false);
  player.getPlayerState = () => -1; stalled.update(6);
  assert.equal(stalled.frame, null); assert.deepEqual(calls.slice(-3), [0, "play", "destroy"]);
  stalled.onDestroy();
});
