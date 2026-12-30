import assert from "node:assert/strict";
import { parseArgs } from "node:util";
import { openGame } from "./harness.mjs";
import { startSignaling } from "../../server/signal/local.mjs";

const query = expression => `document.querySelector(${JSON.stringify(expression)})`;
function click(g, selector) { return g.evaluate(`${query(selector)}.click()`); }
async function until(game, expression, label, timeout = 45000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (game.errors.length) throw new Error(`${label}: ${game.errors.join("; ")}`);
    const value = await game.evaluate(expression);
    if (value) return value;
    await game.sleep(125);
  }
  const diagnostic = await game.evaluate(`(() => {
    const w = window.reedline?.worker;
    return { dialog: document.querySelector('dialog[open]')?.innerText, worker: w?.error,
      party: w?.state().players, frames: w?.metrics.frames, active: w?.mode.input.active,
      guests: w?.authority?.guests.map(g => ({ active: g.input.record.active, seq: g.input.sequence,
        keys: [...g.input.record.keys], ready: g.ready, dropped: g.dropped })) };
  })()`);
  throw new Error(`${label}: ${JSON.stringify(diagnostic)}`);
}
const pickGun = async (g, kind) => {
  for (const slot of ["primary", "sidearm"]) {
    await click(g, `.rr-card.mine [data-slot="${slot}"]`);
    if (await g.evaluate(`Boolean(document.querySelector('.rr-choice[data-kind="${kind}"]'))`)) return click(g, `.rr-choice[data-kind="${kind}"]`);
  }
  throw new Error("no gun " + kind);
};
const KEY = `localStorage.getItem('reedline-loadout-shoulder')`;
const submitCode = (g, code) => g.evaluate(`(() => {
  const form = document.querySelector('.rr-code form');
  form.elements.code.value = ${JSON.stringify(code)}; form.requestSubmit();
})()`);

async function run(players, dist) {
  assert.ok(players === 2 || players === 4);
  const signal = await startSignaling(), games = [];
  // Headless macOS isolates mDNS host candidates across the local profiles.
  // Use synthetic devices in these temporary profiles only, with STUN off.
  const args = process.platform === "darwin" ? ["--use-fake-device-for-media-stream",
    "--use-fake-ui-for-media-stream", "--allow-loopback-in-peer-connection"] : [];
  try {
    for (let i = 0; i < players; i++) {
      const g = i ? await games[0].openPeer(0x9e3779b9 + i) :
        await openGame({ dist, width: 960, height: 540, args: [...args, "--disable-backgrounding-occluded-windows",
          "--disable-background-timer-throttling", "--disable-renderer-backgrounding"] });
      games.push(g);
      await g.setGraphics();
      await g.send("Emulation.setFocusEmulationEnabled", { enabled: true });
      await g.send("Page.addScriptToEvaluateOnNewDocument", { source: `
        window.REEDLINE_COOP = { stun: false };
        const randomValues = crypto.getRandomValues.bind(crypto);
        crypto.getRandomValues = array => {
          if (array instanceof Uint32Array && array.length === 1) { array[0] = 193961171; return array; }
          return randomValues(array);
        };
      ` });
      await g.openDeck({ flags: "signal=" + encodeURIComponent(signal.base + "/signal") });
    }
    const [host, guest] = games;
    if (players === 2) {
      await submitCode(guest, "ZZZZZZ");
      await until(guest, `${query(".rr-status")}.textContent.includes('확인')`, "invalid room");
      await click(host, ".rr-match");
      await until(host, `${query(".rr-status")}.textContent.includes('1/4')`, "waiting for a random squad");
      await click(guest, ".rr-match");
      for (const g of games) {
        await until(g, `${query(".rr-status")}.textContent.includes('2/4') &&
          ${query(".rr-code output")}.hidden && ${query(".rr-code form")}.hidden`, "matched without a code");
      }
      await click(guest, ".rr-match");
      await until(host, `${query(".rr-status")}.textContent.includes('1/4')`, "random seat available");
      await click(host, ".rr-match");
      for (const g of games) await until(g, `!${query(".rr-code form")}.hidden`, "private lobby available");
    }
    await click(host, ".rr-invite:not([hidden])");
    const code = await until(host, `${query(".rr-code output")}.textContent`, "create room");
    for (let i = 1; i < players; i++) await submitCode(games[i], code);
    await Promise.all(games.map(g => until(g, `document.querySelectorAll('.rr-card:not(.none)').length === ${players}`, "roster")));
    const visit = tab => Promise.all(games.map(g => g.visit(tab)));
    await visit("gear");
    const looks = ["Butter", "Renewa", "Uros", "Butter"].slice(0, players);
    await Promise.all(games.map((g, i) => click(g, `.rr-players button[data-player="${looks[i].toLowerCase()}"]`)));
    await Promise.all(games.map((g, i) => until(g,
      `document.querySelector('.rr-players button[aria-pressed=true]')?.dataset.player === '${looks[i].toLowerCase()}'`, "own outfit")));
    const picks = ["carbine", "smg", "shotgun", "marksman"];
    await Promise.all(games.map((g, i) => pickGun(g, picks[i])));
    const saves = await Promise.all(games.map(g => g.evaluate(KEY)));
    assert.ok(saves.every(Boolean) && new Set(saves).size === players, "each seat has a distinct local kit");
    await visit("launch");
    await Promise.all(games.map(g => click(g, ".rr-card.mine .rr-ready")));
    await Promise.all(games.map((g, i) => until(g, `window.reedline?.worker?.metrics.frames > 4 &&
      [reedline.worker.mode.combat.session.equipment.primary?.kind, reedline.worker.mode.combat.session.equipment.sidearm?.kind].includes('${picks[i]}')`, "live raid", 90000)));
    const mapShape = g => g.evaluate(`JSON.stringify([reedline.worker.mode.map.subtitle, reedline.worker.mode.map.spawn, reedline.worker.mode.map.exits])`);
    const initial = await mapShape(host);
    for (const g of games.slice(1)) assert.equal(await mapShape(g), initial);
    // The initial dive also moves the players but doesn't accept walking or aiming.
    await Promise.all(games.map(g => until(g, `reedline.worker.mode.input.active &&
      reedline.worker.state().players.every(p => p.alive) && !reedline.worker.mode.aimFollowCamera.fall.active`, "touchdown before walking", 50000)));
    const before = await Promise.all(games.map(g => g.evaluate("reedline.worker.state().player")));
    assert.equal(new Set(before.map(p => p.id)).size, players);
    const expectedLooks = Object.fromEntries(before.map((p, i) => [p.id, looks[i]]));
    for (const g of games) {
      const models = await g.evaluate(`Object.fromEntries(reedline.worker.mode.players.map(p =>
        [p.id, ${JSON.stringify(looks)}.find(name => p.root.getObjectByName(name)) ?? null]))`);
      assert.deepEqual(models, expectedLooks, "each screen renders the selected model for every player");
    }
    const moved = `(${JSON.stringify(before)}).every(start => reedline.worker.state().players.some(
      p => p.id === start.id && Math.hypot(p.x - start.x, p.z - start.z) > .35))`;
    await Promise.all(games.map(g => g.key("KeyW", true)));
    await Promise.all(games.map(g => until(g, moved, "whole party moving on every screen")));
    for (const g of games) {
      await g.key("KeyW", false);
      if (g !== host) assert.ok(await g.evaluate("!!reedline.worker.query.physics?.physics"), "guest physics world");
    }
    // A guest opens only their own chart. The off-centre marker
    // must replicate to every seat and clearing it must follow the same path.
    await guest.tap("Tab");
    await guest.until('!!document.querySelector(".round-map:not([hidden])")', "guest chart");
    assert.equal(await host.evaluate("reedline.worker.mode.mission.mapOpen"), false);
    const guestActor = `reedline.worker.mode.players.find(p => p.id === ${JSON.stringify(before[1].id)})`;
    await guest.mapPin();
    await Promise.all(games.map(g => g.until(`${guestActor}?.pinX != null && ${guestActor}.pinZ != null`, "guest pin")));
    const pins = await Promise.all(games.map(g => g.evaluate(`[${guestActor}.pinX, ${guestActor}.pinZ]`)));
    for (const p of pins) assert.deepEqual(p, pins[0]);
    await guest.mapPin();
    await Promise.all(games.map(g => g.until(`${guestActor}.pinX == null && ${guestActor}.pinZ == null`, "guest clears pin")));
    await guest.tap("Tab");
    await guest.until("!reedline.worker.mode.mission.mapOpen && !reedline.worker.mode.aimFollowCamera.mapHeld", "guest chart closed");
    console.log(`TPS co-op ${players}: roster, seeded map, loadouts, movement and shared pins passed`);
    // A turn and a tap in the same frame must use that frame's sight on both routes.
    await Promise.all([host, guest].map(async g => {
      const { turned, error } = await g.evaluate(`new Promise(resolve => {
        const m = reedline.worker.mode, input = m.input, { endFrame, locked } = input, start = m.render.yaw;
        input.locked = true;
        // An Alt-click can reacquire pointer lock. Chrome's initial warp is
        // discarded before the first real report for the same-frame shot.
        if (input.freshLock) input.move({ pointerType: "mouse", movementX: 0, movementY: 0, buttons: 0 });
        input.move({ pointerType: "mouse", movementX: 10, movementY: 0, buttons: 0 });
        input.clicks.push({ button: 0 });
        input.endFrame = function() {
          const yaw = m.commands[m.localPlayerIndex].camera.yaw;
          input.endFrame = endFrame; input.locked = locked;
          endFrame.call(input);
          resolve({ turned: Math.abs(yaw - start), error: Math.abs(yaw - m.render.yaw) });
        };
      })`);
      assert.ok(turned > .001 && error < .00001, `TPS turn ${turned}, sight error ${error}`);
    }));
    // No survivor can call. All must come back with the same budget.
    for (const i of games.keys()) {
      await host.evaluate(`reedline.worker.configure({ playerIndex: ${i}, down: true, enemies: 0, smoke: true })`);
      if (!i) {
        await until(guest, "document.querySelector('.call-cooldowns .call-label')?.textContent.includes('증원 대기 1명')", "teammate requesting a call");
        await until(guest, "reedline.worker.mode.partyById.get('player').networkPose?.clipTime > .5", "guest sees host falling");
      }
    }
    await Promise.all(games.map(g => until(g, "reedline.worker.state().players.every(p => !p.alive)", "squad down")));
    await Promise.all(games.map(async (g, i) => {
      await until(g, "reedline.worker.state().players.every(p => p.alive) && reedline.worker.mode.input.active", `seat ${i} back in play`);
      await until(g, "reedline.worker.mode.players.every(p => p.root.visible && !p.networkPose?.action)", "no rider stuck in a pod or fall pose");
      // Empty pods can stay visible together after their riders walk out.
      assert.equal(await g.evaluate("reedline.creations().missed"), 0, "pod fades reuse the prepared materials");
      assert.deepEqual(g.errors, []);
      await g.evaluate("reedline.worker.mode.input.holdCall(true)");
      await until(g, `document.querySelector('.call-row[data-kind=reinforce] .call-label')?.textContent === '증원 ×${4 * players}'`, "shared tickets");
      assert.equal(await g.evaluate(KEY), saves[i]);
    }));
    console.log(`co-op ${players}: squad down, ${players} automatic returns and ${4 * players} shared tickets on every screen`);
  } catch (error) {
    for (const g of games) console.error("party", g.errors, await g.evaluate(
      "document.body.innerText.slice(0,300)").catch(() => "page closed"));
    throw error;
  } finally {
    await Promise.allSettled(games.slice(1).map(g => g.close()));
    await games[0]?.close();
    await signal.close();
  }
}

const { values, positionals } = parseArgs({ allowPositionals: true, options: {
  dist: { type: "string", default: process.env.TPS_DIST || "dist" }, shoulder: { type: "boolean" },
} });
for (const count of positionals.length ? positionals.map(Number) : [2, 4]) await run(count, values.dist);
