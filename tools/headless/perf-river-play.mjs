// Normal build, deck to riverbank. The seed is fixed before the terrain worker
// generates the field. Drive only the UI and hardware input after deployment.
// node tools/headless/perf-river-play.mjs --dist dist --out /tmp/fight.json
// Use --advance 21 for the pre-gouache-water 555f009 deck. Compare on one GPU.
// --moving follows the flank. With --reference, compare both runs up to
// the first down. Never count a respawn as a cheap combat frame.
import assert from "node:assert/strict";
import fs from "node:fs";
import { parseArgs } from "node:util";
import { openGame } from "./harness.mjs";

const { values } = parseArgs({ options: {
  dist: { type: "string" }, out: { type: "string" }, reference: { type: "string" },
  uncapped: { type: "boolean" }, retina: { type: "boolean" }, wide: { type: "boolean" },
  moving: { type: "boolean" },
  advance: { type: "string", default: "0" },
} });
const advance = Number(values.advance);
assert(Number.isSafeInteger(advance) && advance >= 0);
if (values.out) assert.notEqual(values.out, values.reference, "Save the new measurement separately");
const reference = values.reference && JSON.parse(fs.readFileSync(values.reference, "utf8"));
const [width, height, deviceScaleFactor] = values.retina ? [1710, 1107, 2] : [3744, 1890, 1];
const turn = [-1110, values.wide || values.moving ? -290 : -360], fieldSeed = 853158161;
const follow = values.moving ? [[145, 70], [260, 35]] : [];
const game = await openGame({ seed: 16, dist: values.dist, width, height,
  args: values.uncapped ? ["--disable-gpu-vsync", "--disable-frame-rate-limit"] : [] });
const { evaluate, send, until, key, tap, sleep } = game;
const snap = name => values.out && game.screenshot(values.out + "." + name + ".jpg");

// Runs in the page. Use the callback that actually submitted the frame.
// Disregard the map, loading animation and other requestAnimationFrame users.
function observe(seed) {
  const test = window.riverTest = { moves: [], starts: [], inputs: [], live: false };
  const post = Worker.prototype.postMessage;
  Worker.prototype.postMessage = function (data, ...rest) {
    if (data?.seed != null && "faction" in data) {
      test.requested = data.seed;
      data = { ...data, seed };
      Worker.prototype.postMessage = post;
      this.addEventListener("message", ({ data: { document: field } }) => {
        if (!field) return;
        test.field = { seed: field.generator.seed, job: field.mission.job, spawn: field.spawn,
          enemies: field.entities.filter(e => e.kind === "enemySpawn").map(e => [e.x, e.z, e.role]) };
      }, { once: true });
    }
    return post.call(this, data, ...rest);
  };
  const raf = requestAnimationFrame, proto = WebGL2RenderingContext.prototype, draw = proto.drawArrays;
  let start, submitted = false;
  window.requestAnimationFrame = cb => raf(t => {
    start = performance.now();
    submitted = false;
    return cb(t);
  });
  proto.drawArrays = function () {
    if (test.live && !submitted && this.canvas === test.canvas) {
      test.starts.push(start);
      submitted = true;
    }
    return draw.apply(this, arguments);
  };
  document.addEventListener("pointermove", e => {
    if (document.pointerLockElement && (e.movementX < -16 || test.tracking))
      test.moves.push([e.movementX, e.movementY]);
  });
  for (const event of ["mousedown", "mouseup", "keydown", "keyup"]) {
    document.addEventListener(event, e => {
      if (test.live && !e.repeat) test.inputs.push([performance.now(), event, e.code ?? e.button]);
    }, true);
  }
  test.read = () => {
    const hp = document.querySelector(".player-health-number")?.textContent;
    const ammo = document.querySelector(".slot-ammo>b")?.textContent;
    const mags = document.querySelector(".loadout-mags")?.textContent;
    return { hp: parseInt(hp, 10), ammo: Number(ammo), mags: parseInt(mags, 10) };
  };
  test.watchHud = () => {
    const hp = document.querySelector(".player-health-number"), ammo = document.querySelector(".slot-ammo>b");
    const sample = () => test.history.push([performance.now(), parseInt(hp.textContent, 10), Number(ammo.textContent)]);
    test.history = [];
    sample();
    const observer = new MutationObserver(sample);
    for (const item of [hp, ammo]) observer.observe(item, { childList: true, subtree: true, characterData: true });
    return test.read();
  };
  test.device = () => {
    const canvas = test.canvas = [...document.querySelectorAll("canvas")].find(c =>
      c.width === Math.round(innerWidth * devicePixelRatio) && c.getContext("webgl2"));
    const gl = canvas.getContext("webgl2");
    return { size: [gl.drawingBufferWidth, gl.drawingBufferHeight], scale: devicePixelRatio,
      gpu: gl.getParameter(gl.getExtension("WEBGL_debug_renderer_info").UNMASKED_RENDERER_WEBGL) };
  };
}

async function position(name) {
  await tap("Tab");
  await until('!!document.querySelector(".round-map:not([hidden])")', "chart");
  await sleep(180);
  await snap(name);
  const mark = await evaluate('document.querySelector(".round-map-me").style.transform');
  const [x, z] = mark.match(/-?\d+(?:\.\d+)?/g).map(Number);
  await tap("Tab");
  await sleep(180);
  // Translate the 440-pixel map marker back to metres on this 600 m field.
  return [x * 600 / 440, z * 600 / 440];
}

async function hold(keys, ms) {
  for (const k of keys) await key("Key" + k, true);
  await sleep(ms);
  for (const k of keys) await key("Key" + k, false);
}

let buttons = 0;
async function mouse(button, down, x = width / 2, y = height / 2) {
  const bit = button === "left" ? 1 : 2;
  if (button) buttons = down ? buttons | bit : buttons & ~bit;
  await send("Input.dispatchMouseEvent", { x, y, buttons,
    type: button ? (down ? "mousePressed" : "mouseReleased") : "mouseMoved",
    ...button && { button, clickCount: 1 } });
}

async function aim() {
  const lock = await send("Runtime.evaluate", { expression:
    "riverTest.canvas.requestPointerLock().then(() => document.pointerLockElement === riverTest.canvas)",
    returnByValue: true, awaitPromise: true, userGesture: true });
  assert.equal(lock.result.value, true, "Could not lock the mouse to the game");
  await mouse();
  await sleep(150);
  await mouse(null, false, width / 2 + 1);
  await mouse(null, false, width / 2 + 2);
  await sleep(160);
  for (let i = 1; i <= 9; i++) {
    await mouse(null, false, Math.floor(width / 2 + 2 + turn[0] * i / 9), Math.floor(height / 2 + turn[1] * i / 9));
    await sleep(17);
  }
  const delta = await evaluate("riverTest.moves.reduce(([x,z],[a,b]) => [x+a,z+b], [0,0])");
  assert.deepEqual(delta, turn, "Camera input changed");
  await sleep(450);
  await mouse("right", true);
  await sleep(300);
}

async function burst(ms, strafe) {
  if (strafe) await key("Key" + strafe, true);
  await mouse("left", true);
  await sleep(ms);
  await mouse("left", false);
  if (strafe) await key("Key" + strafe, false);
}

async function followFlank([dx, dy]) {
  // A locked pointer starts at the centre after a click. Measure the
  // actual movement before correcting any subpixel rounding on the Mac.
  await evaluate("riverTest.moves.length = 0; riverTest.tracking = true");
  let x, y;
  for (let i = 1; i <= 6; ++i) {
    x = Math.floor(width / 2 + dx * i / 6);
    y = Math.floor(height / 2 + dy * i / 6);
    await mouse(null, false, x, y);
    await sleep(20);
  }
  const total = () => evaluate("riverTest.moves.reduce(([x,y],[a,b]) => [x+a,y+b], [0,0])");
  const [a, b] = await total();
  if (a !== dx || b !== dy) {
    await mouse(null, false, x + dx - a, y + dy - b);
    await sleep(70);
  }
  assert.deepEqual(await total(), [dx, dy], "Flank input changed");
  await evaluate("riverTest.tracking = false");
  await sleep(410);
}

async function reload(first, second, rest, settle, flank) {
  await mouse("right", false);
  await tap("KeyR");
  await hold(first[0], first[1]);
  await hold(second[0], second[1]);
  await sleep(rest);
  if (flank) await followFlank(flank);
  await mouse("right", true);
  await sleep(settle);
}

function aliveMs({ starts, history }) {
  const down = history.find(([, hp]) => hp <= 0);
  return Math.min(starts.at(-1), down?.[0] ?? Infinity) - starts[0];
}

function stats(run, limit = aliveMs(run)) {
  const starts = run.starts.filter(t => t - run.starts[0] <= limit);
  const times = starts.slice(1).map((t, i) => t - starts[i]).sort((a, b) => a - b);
  const ms = starts.at(-1) - starts[0], frames = times.length;
  assert(ms > 11000 && ms < (values.moving ? 28500 : 14000) && frames > 30 && times[0] > 0, "Invalid fight intervals");
  const percentile = p => times[Math.ceil(frames * p) - 1];
  return { frames, ms, fps: 1000 * frames / ms, p95: percentile(.95), p99: percentile(.99),
    peak: times.at(-1), over25: times.filter(t => t >= 25).length };
}

try {
  await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor, mobile: false,
    screenWidth: width, screenHeight: height });
  await send("Page.addScriptToEvaluateOnNewDocument", { source: "(" + observe + ")(" + fieldSeed + ")" });
  await send("Page.bringToFront");
  await send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await game.navigate();
  await until('!!document.querySelector(".title-screen__coop")?.offsetWidth', "title screen");
  assert.equal(await evaluate("typeof window.reedline"), "undefined", "Use the normal build");
  await tap("Enter");
  await game.onDeck();
  if (advance) await evaluate("for (let i = 0; i < " + advance + "; i++) Math.random()");
  await game.visit("launch");
  await evaluate('document.querySelector(".rr-card.mine .rr-ready").click()');
  await until('!!document.querySelector("#interface.walking") && !document.querySelector(".raid-preparation, .ready-room")',
    "deployment", 115000);
  const { requested, field, device } = await evaluate("({requested:riverTest.requested,field:riverTest.field,device:riverTest.device()})");
  assert(field.seed === fieldSeed && field.job === "statue" && field.enemies.length === 87, "Field or mission changed");
  assert.deepEqual(device.size, [width * deviceScaleFactor, height * deviceScaleFactor]);
  assert.doesNotMatch(device.gpu, /swiftshader|llvmpipe|software/i);
  const setup = { field, device, turn, uncapped: !!values.uncapped };
  if (values.moving) setup.follow = follow;
  if (reference) assert.deepEqual(setup, reference.setup, "Cannot compare different fields, inputs or devices");
  await sleep(7600);
  const spawn = await position("spawn");
  assert(Math.hypot(spawn[0] - 144.25, spawn[1] - 182.2) < 1, "Start position changed");
  await hold("AW", 13900);
  await sleep(70);
  const bank = await position("bank");
  assert(Math.hypot(bank[0] - 105.9, bank[1] - 181) < .9, "Did not reach the same riverbank");
  await aim();
  const before = await evaluate("riverTest.watchHud()");
  await evaluate("riverTest.live = true");
  await burst(1040);
  await sleep(210);
  await burst(1420);
  await reload(["D", 620], ["A", 650], 710, 260);
  await burst(1620);
  await sleep(250);
  await burst(1190);
  await reload(["A", 700], ["D", 720], 790, 195);
  await burst(1150, values.moving && "D");
  if (values.moving) {
    await sleep(240);
    await burst(1390, "A");
    for (const [i, flank] of follow.entries()) {
      await reload([i ? "A" : "D", 680], [i ? "D" : "A", 690], 125, 235, flank);
      await burst(1420, "D");
      await sleep(260);
      await burst(1300, "A");
    }
  }
  await evaluate("riverTest.live = false");
  await snap("fire");
  await mouse("right", false);
  const data = await evaluate("({starts:riverTest.starts, inputs:riverTest.inputs, history:riverTest.history, after:riverTest.read(), locked:!!document.pointerLockElement})");
  // The spare count rounds up. Only a rise in loaded rounds confirms
  // a finished reload. Require the gun to have fired in each burst too.
  assert(data.locked && data.history.every(([, hp]) => Number.isFinite(hp)), "Missing health or mouse unlocked");
  const down = data.history.find(([, hp]) => hp <= 0);
  assert(values.moving || !down, "Player down in the short run");
  const history = data.history.filter(([t]) => !down || t < down[0]);
  const fight = stats(data), bursts = data.inputs.filter(([, k, button]) => k === "mousedown" && button === 0);
  const inserts = history.filter(([, , rounds], i, list) => i > 0 && rounds > list[i - 1][2]);
  const fired = bursts.filter(([start]) => !down || start < down[0]).map(([start], i) => history.some(([t, , rounds], j, list) =>
    j > 0 && t >= start && t < (bursts[i + 1]?.[0] ?? Infinity) && rounds < list[j - 1][2]));
  const limit = reference && Math.min(aliveMs(data), aliveMs(reference));
  const paired = reference && { limit, previous: stats(reference, limit), current: stats(data, limit) };
  const checks = { fired, reloads: inserts.length, downAt: down ? down[0] - data.starts[0] : null };
  console.log(device, { field: field.seed, spawn, bank, before, after: data.after, ...checks, fight, paired });
  assert.deepEqual(game.errors, []);
  assert.equal(data.inputs.filter(([, k, code]) => k === "keydown" && code === "KeyR").length, values.moving ? 4 : 2);
  assert.equal(bursts.length, values.moving ? 10 : 5);
  assert(fired.length >= 5 && fired.slice(0, 5).every(Boolean), "Check ammunition spent in the first five bursts");
  assert(inserts.length >= 2 && inserts.length <= (values.moving ? 4 : 2), "Check loaded round count during reloads");
  if (values.out) fs.writeFileSync(values.out, JSON.stringify({
    setup, requested, advance, spawn, bank, before, ...data, ...checks, fight, paired,
  }, null, 2));
} finally {
  await game.close();
}
