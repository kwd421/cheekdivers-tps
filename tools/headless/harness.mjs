// Shared headless-Chrome harness for the built game (ANGLE Metal / D3D11).
//   const game = await openGame({ dist: process.env.TPS_DIST || "dist" });
//   await game.openDeck({ seed: 3 });
//   await game.deploy();
//   await game.screenshot("out.png"); game.errors; await game.close();
// Seed both random streams to reproduce a field in a fresh browser.
import { tpsControls } from "./tps-controls.mjs";
import { spawn } from "node:child_process";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const types = { ".wasm": "application/wasm", ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json",
  ".glb": "model/gltf-binary", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".mp3": "audio/mpeg", ".mp4": "video/mp4", ".woff2": "font/woff2", ".wav": "audio/wav", ".txt": "text/plain" };

// Run inside the test page. Take the same route as a click on a station
// or the launch button. Wait for walking to finish before choosing equipment.
export async function visitDeck(room, tab) {
  if (!room?.classList.contains("deck")) throw new Error("Expected the TPS deck");
  if (room.dataset.view === tab) return;
  const button = room.dataset.view === "gear" && tab === "launch" ? ".rr-card.mine .rr-ready" : ".deck-station[data-stop=" + tab + "]";
  const stop = room.querySelector(button);
  if (!stop || stop.disabled) throw new Error("Unavailable deck station: " + tab);
  stop.click();
  const until = performance.now() + 30000;
  while (room.dataset.view !== tab) {
    if (performance.now() >= until) throw new Error("Did not reach " + tab);
    await new Promise(resolve => setTimeout(resolve, 50));
  }
}

async function serveBuild(dist) {
  const root = path.resolve(dist);
  if (!fs.statSync(root, { throwIfNoEntry: false })?.isDirectory()) throw new Error("Missing game directory " + root);
  const server = http.createServer((req, res) => {
    const file = path.join(root, decodeURIComponent(new URL(req.url, "http://x").pathname).replace(/\/$/, "/index.html"));
    if (!file.startsWith(root + path.sep) || !fs.statSync(file, { throwIfNoEntry: false })?.isFile()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "content-type": types[path.extname(file)] || "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}/`;
  return { server, base };
}

export async function openGame({ dist = process.env.TPS_DIST || "dist", seed = 0x9e3779b9, width = 1600, height = 900, continueUuids = false, profileRoot = os.tmpdir(), args = [], headless = true, profileDir = null } = {}) {
  const { server, base } = await serveBuild(dist);
  fs.mkdirSync(profileRoot, { recursive: true });
  sweepStaleProfiles(profileRoot);
  const profile = profileDir ?? fs.mkdtempSync(path.join(profileRoot, "reedline-headless-"));
  if (profileDir) { fs.mkdirSync(profileDir, { recursive: true }); fs.rmSync(path.join(profileDir, "DevToolsActivePort"), { force: true }); }
  const portFile = path.join(profile, "DevToolsActivePort");
  const mac = process.platform === "darwin";
  const executable = mac ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "C:/Program Files/Google/Chrome/Application/chrome.exe";
  const chrome = spawn(process.env.CHROME || executable, [
    "--remote-debugging-port=0", ...(headless ? ["--headless=new"] : []), "--mute-audio", mac ? "--use-angle=metal" : "--use-angle=d3d11", "--enable-gpu",
    // Successive maps are independent. A history entry can retain an entire
    // WebGL scene while the next one loads. No probe navigates back to it.
    "--disable-features=BackForwardCache", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required",
    `--window-size=${width},${height}`, "--user-data-dir=" + profile, ...args, "about:blank"], { stdio: "ignore" });
  // A script that exits without close() (crash, process.exit, timeout) must
  // not leave Chrome running or its ~80 MB profile behind (450 GB piled up by 2026-11-18).
  const abandon = () => { try { chrome.kill(); } catch {} if (!profileDir) try { fs.rmSync(profile, { recursive: true, force: true }); } catch {} };
  process.once("exit", abandon);
  let ws, port;
  const chromeDeadline = Date.now() + 60000;
  while (!ws && chrome.exitCode === null && Date.now() < chromeDeadline) {
    try {
      // The OS assigns a port to this profile, even when several checks start together.
      port = Number(fs.readFileSync(portFile, "utf8").split("\n", 1)[0]);
      const page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === "page");
      if (page) ws = new WebSocket(page.webSocketDebuggerUrl);
    } catch { /* Chrome has not published its debugger endpoint yet. */ }
    if (!ws) await sleep(250);
  }
  const shutdown = async () => {
    const exited = chrome.exitCode === null && chrome.signalCode === null
      ? new Promise(resolve => chrome.once("exit", resolve)) : null;
    if (exited) chrome.kill();
    server.close();
    await exited;
    if (!profileDir) await fs.promises.rm(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
    process.off("exit", abandon);
  };
  try {
    if (!ws) throw new Error("Chrome did not start");
    const host = await connectPage(ws, base, seed, continueUuids, shutdown);
    // Each local co-op participant has distinct storage, focus and a worker.
    // New windows keep requestAnimationFrame active on every participant.
    host.openPeer = async (peerSeed = seed, peerDist = dist) => {
      const endpoint = "http://127.0.0.1:" + port;
      const { webSocketDebuggerUrl } = await (await fetch(endpoint + "/json/version")).json();
      const control = new WebSocket(webSocketDebuggerUrl);
      const { send } = await connect(control);
      const { browserContextId } = await send("Target.createBrowserContext", { disposeOnDetach: true });
      let alternate;
      try {
        if (peerDist !== dist) alternate = await serveBuild(peerDist);
        const { targetId } = await send("Target.createTarget", {
          browserContextId, url: "about:blank", newWindow: true, width, height,
        });
        const page = (await (await fetch(endpoint + "/json")).json()).find(p => p.id === targetId);
        if (!page) throw new Error("Missing peer target " + targetId);
        return await connectPage(new WebSocket(page.webSocketDebuggerUrl), alternate?.base ?? base, peerSeed, false, async () => {
          try { await send("Target.disposeBrowserContext", { browserContextId }); } finally { control.close(); alternate?.server.close(); }
        });
      } catch (error) { control.close(); alternate?.server.close(); throw error; }
    };
    return host;
  } catch (error) { await shutdown(); throw error; }
}

async function connect(ws) {
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error("Could not open the Chrome debugger"));
  });
  let nextId = 0;
  const pending = new Map(), listeners = new Map(), errors = [], logs = [];
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++nextId;
    pending.set(id, { resolve, reject, method });
    ws.send(JSON.stringify({ id, method, params }));
  });
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    listeners.get(m.method)?.(m.params);
    const response = pending.get(m.id);
    if (response) {
      pending.delete(m.id);
      if (m.error) response.reject(new Error(`${response.method}: ${m.error.message}`));
      else response.resolve(m.result);
    }
    if (m.method === "Runtime.exceptionThrown")
      errors.push("exception: " + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).slice(0, 3000));
    if (m.method === "Runtime.consoleAPICalled") {
      const text = m.params.args.map((a) => a.value ?? a.description ?? "").join(" ");
      if (m.params.type === "error") errors.push("console.error: " + text.slice(0, 3000));
      logs.push(text);
    }
  };
  ws.onclose = () => {
    for (const { reject, method } of pending.values()) reject(new Error("Chrome closed during " + method));
    pending.clear();
  };
  return { send, listeners, errors, logs };
}

async function connectPage(ws, base, seed, continueUuids, release) {
  const { send, listeners, errors, logs } = await connect(ws);
  let navigated = false;
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `
    (() => { let a = ${seed} | 0; Math.random = () => { a |= 0; a = a + 0x6d2b79f5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296; };
      // Independent stream for crypto.randomUUID (three's own generateUUID still draws Math.random).
      let uuidSeed = (${seed} ^ 0xa5a5a5a5) | 0;
      const uuidKey = "reedline.headless.uuid.${seed}";
      if (${continueUuids}) {
        const savedSeed = sessionStorage.getItem(uuidKey);
        if (savedSeed !== null) uuidSeed = Number(savedSeed) | 0;
      }
      crypto.randomUUID = () => {
        let hex = "";
        for (let i = 0; i < 4; i++) {
          uuidSeed = uuidSeed + 0x6d2b79f5 | 0;
          let t = Math.imul(uuidSeed ^ uuidSeed >>> 15, 1 | uuidSeed);
          t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
          hex += ((t ^ t >>> 14) >>> 0).toString(16).padStart(8, "0");
        }
        if (${continueUuids}) sessionStorage.setItem(uuidKey, String(uuidSeed));
        hex = hex.slice(0, 12) + "4" + hex.slice(13, 16)
          + ((parseInt(hex[16], 16) & 3) | 8).toString(16) + hex.slice(17);
        return hex.slice(0, 8) + "-" + hex.slice(8, 12) + "-" + hex.slice(12, 16)
          + "-" + hex.slice(16, 20) + "-" + hex.slice(20);
      };
    })();` });

  const evaluate = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const game = {
    base, errors, logs, send, evaluate, sleep,
    on(method, listener) { listeners.set(method, listener); },
    async chooseRaidWeapon(kind = "pistol", { optional = false } = {}) {
      const selected = await evaluate(`(async () => {
        const deadline = performance.now() + 30000;
        while (performance.now() < deadline) {
          // The ready room: the gun's slot, the gun, ready.
          const room = document.querySelector(".ready-room");
          if (room) {
            const visit = ${visitDeck};
            await visit(room, "gear");
            for (const slot of ["primary", "sidearm"]) {
              room.querySelector('.rr-card.mine [data-slot="' + slot + '"]').click();
              const choice = room.querySelector('.rr-choice[data-kind="' + ${JSON.stringify(kind)} + '"]');
              if (!choice) continue;
              choice.click();
              await visit(room, "launch");
              room.querySelector(".rr-card.mine .rr-ready").click();
              return true;
            }
            return false;
          }
          if (${optional} && document.querySelector(".raid-preparation, #interface.walking")) return true;
          await new Promise(resolve => setTimeout(resolve, 100));
        }
        return false;
      })()`);
      if (!selected) throw new Error(`Raid weapon unavailable: ${kind}`);
    },
    async navigate(query = "") {
      errors.length = 0;
      logs.length = 0;
      const target = new URL(base + query);
      const navigation = await send("Page.navigate", { url: target.href });
      if (navigation.errorText) throw new Error(`page navigation failed: ${navigation.errorText}`);
      // Check the current loader even on same-URL reloads. Busy pages can take
      // longer than 20 seconds, and a load event alone has no loader identity.
      const deadline = Date.now() + 60000;
      while (Date.now() < deadline) {
        try {
          const { frame } = (await send("Page.getFrameTree")).frameTree;
          if (!navigation.loaderId || frame.loaderId === navigation.loaderId) {
            const state = await evaluate("({ ready: document.readyState === 'complete', url: location.href })");
            const loaded = new URL(state.url);
            // Production strips debug query parameters without changing the document.
            const sameDocument = loaded.origin === target.origin && loaded.pathname === target.pathname;
            if (state.ready && (navigation.loaderId ? sameDocument : loaded.href === target.href)) {
              // Collect the previous page's detached scene between probes,
              // never in a measured frame or on an initial cold load.
              if (navigated) await send("HeapProfiler.collectGarbage");
              navigated = true;
              return;
            }
          }
        } catch { /* Execution context can disappear while the document swaps. */ }
        await sleep(250);
      }
      throw new Error(`page navigation timed out: ${target.href}`);
    },
    async screenshot(file) {
      const shot = await send("Page.captureScreenshot", { format: file.endsWith(".jpg") ? "jpeg" : "png" });
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, Buffer.from(shot.data, "base64"));
    },
    async close() {
      ws.close();
      await release();
    },
  };
  return Object.assign(game, tpsControls(game, visitDeck));
}

// Profiles left by runs that were killed outright (no exit handler ran).
function sweepStaleProfiles(root) {
  const cutoff = Date.now() - 6 * 3600e3;
  for (const name of fs.readdirSync(root)) {
    if (!name.startsWith("reedline-headless-")) continue;
    const dir = path.join(root, name);
    try { if (fs.statSync(dir).mtimeMs < cutoff) fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  }
}
