// One deck and one generated TPS battlefield. Use the same station controls
// and physical inputs as the browser, with the developer API for observation.
export const FIELD = "shoulder-random";
export const FIELD_SEED = 3;
export const LIGHT_GRAPHICS = {
  resolution: 540, antialias: false, grass: 0, ambient: false, shadows: false, bloom: false, autoQuality: false, fpsCap: 60,
};

export function fieldSeeds(defaults = [FIELD_SEED]) {
  const index = process.argv.indexOf("--seeds");
  if (index < 0) return defaults;
  const entries = process.argv[index + 1]?.split(",");
  if (!entries?.every(value => /^\d+$/.test(value))) throw new Error("Expected --seeds 3,7");
  return entries.map(Number);
}

export function fieldQuery(seed = FIELD_SEED, flags = "") {
  if (!Number.isSafeInteger(seed) || seed < 0) throw new Error("Invalid field seed: " + seed);
  const query = new URLSearchParams(flags);
  query.set("dev", "");
  query.set("raid-handles", "");
  query.set("seed", String(seed));
  return "?" + query;
}

export function tpsControls(game, visitDeck) {
  const { evaluate, send } = game;
  async function until(expression, label, timeout = 45000) {
    const deadline = Date.now() + timeout;
    do {
      if (game.errors.length) throw new Error(label + ": " + game.errors.join("\n"));
      const value = await evaluate(expression);
      if (value) return value;
      await game.sleep(100);
    } while (Date.now() < deadline);
    const diagnostic = await evaluate(`({
      page: location.search, deck: document.querySelector(".ready-room")?.dataset.view,
      status: document.querySelector(".rr-status")?.textContent, loading: document.querySelector(".raid-preparation")?.innerText,
      dialog: document.querySelector("dialog[open]")?.innerText, error: document.querySelector("#error")?.textContent,
      active: window.__reedlineRaid?.input?.active, keys: [...(window.__reedlineRaid?.input?.keys ?? [])],
      sprint: window.__reedlineRaid?.player?.sprinting, latch: window.__reedlineRaid?.player?.sprintToggle,
      position: window.__reedlineRaid?.player?.position, frames: window.reedline?.worker?.metrics?.frames,
    })`);
    throw new Error(label + " timed out " + JSON.stringify(diagnostic));
  }
  async function key(code, down) {
    const name = code.startsWith("Key") ? code.slice(3).toLowerCase() : code.replace(/(Left|Right)$/, "");
    const keyCode = { Shift: 16, Tab: 9, Enter: 13, Escape: 27, Alt: 18, Space: 32 }[name] ?? name.toUpperCase().charCodeAt(0);
    await send("Input.dispatchKeyEvent", {
      type: down ? "rawKeyDown" : "keyUp", code, key: name, windowsVirtualKeyCode: keyCode,
      modifiers: down && name === "Shift" ? 8 : 0,
    });
  }
  async function tap(code) { await key(code, true); await key(code, false); }
  async function mapPin() {
    // A DOM marker can exist while the entire chart lies below the viewport.
    const point = await evaluate(`(() => {
      const chart = document.querySelector(".round-map:not([hidden])"), rect = chart.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1 || rect.left < 0 || rect.top < 0 ||
          rect.right > innerWidth || rect.bottom > innerHeight) return null;
      const paper = chart.querySelector(".chart-paper").getBoundingClientRect();
      return { x: Math.round(paper.left + .62 * paper.width), y: Math.round(paper.top + .56 * paper.height) };
    })()`);
    if (!point) throw new Error("Chart outside viewport");
    if (!await evaluate("!!document.pointerLockElement")) {
      await send("Input.dispatchMouseEvent", { type:"mouseMoved", ...point });
      await until(`(() => {
        const cursor = document.querySelector(".round-map-cursor").getBoundingClientRect();
        return Math.abs(cursor.left + cursor.width / 2 - ${point.x}) < 2 &&
          Math.abs(cursor.top + cursor.height / 2 - ${point.y}) < 2;
      })()`, "map cursor follows mouse", 3000);
    }
    for (const type of ["mousePressed", "mouseReleased"])
      await send("Input.dispatchMouseEvent", { type, ...point, button: "left", modifiers: 1, clickCount: 1 });
  }
  async function onDeck() {
    await until(`!!document.querySelector(".ready-room.deck[data-view=walk] .deck-wait[hidden]")`, "deck and crew");
  }
  async function openDeck({ seed = FIELD_SEED, flags = "", job } = {}) {
    await game.navigate(fieldQuery(seed, flags));
    await onDeck();
    if (job) {
      await visit("briefing");
      const selector = ".rr-job[data-job=" + job + "]";
      await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
      await until(`document.querySelector(${JSON.stringify(selector)}).getAttribute("aria-pressed") === "true"`, "selected job");
      await tap("Escape");
      await onDeck();
    }
  }
  const visit = tab => evaluate(`(${visitDeck})(document.querySelector(".ready-room"), ${JSON.stringify(tab)})`);
  async function equipCalls(kinds) {
    await visit("gear");
    for (const [index, kind] of kinds.entries()) {
      await evaluate(`document.querySelector('.rr-card.mine [data-slot="call${index}"]').click()`);
      const selector = '.rr-choice[data-kind="' + kind + '"]';
      await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
    }
  }
  async function touchdown() {
    await until(`window.__reedlineRaid?.input?.active && !__reedlineRaid.preparing &&
      (__reedlineRaid.worker ? reedline.worker.metrics.frames > 2 : __reedlineRaid.combat.elapsed > 0) &&
      !__reedlineRaid.combat.dead && !__reedlineRaid.aimFollowCamera.fall.active && !document.querySelector(".raid-preparation")`, "touchdown", 90000);
  }
  async function deploy({ weapon, waitForLanding = true } = {}) {
    if (weapon) await game.chooseRaidWeapon(weapon);
    else {
      await visit("launch");
      await evaluate('document.querySelector(".rr-card.mine .rr-ready").click()');
    }
    await evaluate("reedline.ready(120000)");
    if (waitForLanding) {
      await evaluate(`(async () => {
        if (!reedline.clock.isManual || reedline.worker) return;
        const mode = __reedlineRaid;
        // The first simulation tick starts the drop. Before that tick the
        // camera and player both look ready even though input cannot fire.
        for (let i = 0; i < 40; i++) {
          await reedline.step(30);
          if (mode.input.active && !mode.combat.dead && !mode.aimFollowCamera.fall.active && !mode.combat.drawRemaining) break;
        }
      })()`);
      await touchdown();
    }
    const field = await evaluate(`(() => {
      const { map, thirdPerson } = __reedlineRaid;
      return { id: map.id, thirdPerson, seed: Number(map.subtitle?.split(" / ").at(-1)), spawn: map.spawn };
    })()`);
    if (!field.thirdPerson || field.id !== FIELD || !Number.isInteger(field.seed))
      throw new Error("Expected a generated TPS field " + JSON.stringify(field));
    return field;
  }
  function setGraphics(graphics = LIGHT_GRAPHICS) {
    return send("Page.addScriptToEvaluateOnNewDocument", { source:
      'localStorage.setItem("reedline-settings", ' + JSON.stringify(JSON.stringify({ graphics })) + ')' });
  }
  return { until, key, tap, mapPin, onDeck, openDeck, visit, equipCalls, touchdown, deploy, setGraphics };
}
