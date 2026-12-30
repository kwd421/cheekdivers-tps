import { simulateTraversal, traversalFrozen } from "../../rules/game/traversal-runtime.js";
import { simClock } from "../../engine/core/sim-clock.js";
import { framePacer } from "../../rules/settings/frame-pacing.js";
import { animateMap } from "../world/map-animations.js";
import { animateGroundCover } from "../world/ground-cover.js";
import { profiler } from "../../engine/profiler/frame-profiler.js";
import { warmUi } from "../../engine/ui/ui-warm.js";
import { creationSeal } from "../../engine/render/creation-seal.js";
import { hitches } from "../../engine/profiler/hitch-recorder.js";
import { browserStorage } from "../../engine/platform/browser-storage.js";
import { settings } from "../../rules/settings/settings.js";
import { advanceShaderTime } from "../../engine/render/shader-basics.js";
import "./profile-sections.js";

// The hitch record's frames: a running raid, including redeployment. What it
// adds to a record: the map, enemies up and fighting, the graphics settings.
const hitchLive = (flow) => {
  const raid = flow.traversal;
  return Boolean(raid && !flow.preparingRaid && !raid.preparing && !traversalFrozen(raid));
};
function hitchContext(flow) {
  const raid = flow.traversal, enemies = raid?.ai?.enemies || [];
  let up = 0, combat = 0;
  for (const enemy of enemies) if (enemy.alive && !enemy.profile?.inert) { up++; if (enemy.state === "combat") combat++; }
  return { map: flow.map?.id ?? null, enemies: up, enemiesInCombat: combat, simWorker: Boolean(raid?.worker),
    graphics: JSON.parse(JSON.stringify(settings.graphics)) };
}

// The requestAnimationFrame loop: under a loading shield it only answers the
// preparation's first draw; otherwise it paces, simulates and draws. It only
// reads the ScreenFlow (game/screen-flow.js).
export function createFrameLoop(flow) {
  const { render, canvas, frameRateOverlay } = flow;
  let old = null;
  let lastDrawMap = null, lastDrawRevision = -1, wasFrozen = false;
  const diagnostics = flow.diagnostics;
  hitches.attach(render, { storage: browserStorage, live: () => hitchLive(flow), context: () => hitchContext(flow) });
  function animate(dt) {
    profiler.enter("맵 애니메이션");
    animateMap(flow.map, dt, flow.modes.traversal);
    animateGroundCover(flow.map.root, flow.modes.traversal, dt);
    // Advance visible rigs once per display step even between co-op snapshots.
    flow.modes.traversal?.combat.cover?.view?.animate(dt);
    flow.modes.traversal?.combat.supportCalls?.view?.deliveries.present();
    render.sceneLook?.advance(dt);
    advanceShaderTime(dt);
    profiler.exit();
  }
  function resetTiming() {
    // Loading is explicitly noninteractive. Ordinary foreground stalls still
    // remain in the active RAF/FPS samples, including after pause transitions.
    old = null;
    frameRateOverlay.reset();
    // Keep the loading draw out of the previous world's GPU timing window.
    try { render.gpuTimer?.invalidate(); } catch { /* Diagnostics cannot block loading. */ }
    diagnostics?.reset();
    profiler.resetRaid();
  }
  // One simulation step, no drawing: the frame below, and the dev API's
  // manual-clock steps (dev/dev-api.js), which run many before one draw.
  // True for a solo pause or a final fall.
  function simulate(dt) {
    const workerRaid = flow.modes.traversal;
    if (workerRaid?.worker) {
      if (!workerRaid.worker.sameFrame) workerRaid.update(dt);
      else workerRaid.worker.present(dt);
      const frozen = traversalFrozen(workerRaid);
      if (!frozen) animate(dt);
      return frozen;
    }
    return simulateTraversal(dt, flow.modes, animate);
  }
  // A hidden tab gets no RAF: a worker's timer (not held back like the
  // page's) ticks the world on, undrawn, in steps as the frame's (user
  // 2026-11-11): every ms milliseconds, catching up at most catchUp seconds.
  const HIDDEN = { ms: 33, catchUp: 0.25 };
  let hiddenAt = null;
  const ticker = new Worker(URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${HIDDEN.ms});`],
    { type: "text/javascript" })));
  ticker.onmessage = () => {
    if (!document.hidden || flow.lift || flow.preparingRaid || !flow.map || simClock.manual) { hiddenAt = null; return; }
    const now = performance.now();
    let left = hiddenAt === null ? 0 : Math.min(HIDDEN.catchUp, (now - hiddenAt) / 1000);
    hiddenAt = now;
    const worker = flow.traversal?.worker;
    if (worker?.sameFrame) {
      const dt = simClock.dt(left);
      simulate(dt);
      worker.submit(dt);
      old = null;
      return;
    }
    while (left > 0) { const dt = simClock.dt(left); left -= dt; simulate(dt); }
    old = null;
  };
  async function frame(now) {
    const { map, traversal, frameDiagnostics } = flow;
    if (flow.preparingRaid) {
      old = null;
      const preparation = flow.preparingRaid;
      const initialDraw = preparation.initialDraw;
      if (initialDraw) {
        preparation.initialDraw = null;
        const mode = traversal;
        try {
          if (preparation.mode !== mode || preparation.map !== map ||
              render.renderer.getContext().isContextLost())
            throw new Error("출격 화면이 변경되었거나 3D 화면이 끊겼어.");
          // Visual setup only: even a dt=0 AI/combat tick can fire a restored
          // weapon or change health/positions. Keep gameplay behind the gate.
          mode.prepareFirstDraw();
          render.render(traversal?.player.root.position);
          animateMap(map, 0); // The river's wave sim links its passes after a draw.
          // Three can return normally when the context is lost during submit.
          if (flow.preparingRaid !== preparation || preparation.mode !== mode ||
              preparation.map !== map || render.renderer.getContext().isContextLost())
            throw new Error("출격 화면이 변경되었거나 3D 화면이 끊겼어.");
          lastDrawMap = map; lastDrawRevision = render.revision;
          wasFrozen = false;
          // The loading screen stays until the UI's warm pictures are painted.
          warmUi(preparation.screen?.element).then(initialDraw.resolve, initialDraw.reject);
        } catch (error) { initialDraw.reject(error); }
      }
      requestAnimationFrame(frame);
      return;
    }
    if (flow.lift) {
      if (flow.lift(now)) {
        flow.lift = null;
        flow.leaveWorld();
        flow.openReady(flow.game, flow.report);
      }
      old = null;
      requestAnimationFrame(frame);
      return;
    }
    // The title: no world.
    if (!map) {
      flow.ready?.frame(now);
      old = null;
      requestAnimationFrame(frame);
      return;
    }
    // Option "프레임 제한" (core/frame-pacing.js) picks the refreshes to
    // draw on. Manual-clock runs never skip.
    if (!simClock.manual && !framePacer.draw(now, old)) {
      requestAnimationFrame(frame);
      return;
    }
    // Top-down hosts pipeline authority work. A solo or third-person
    // worker submits and presents the current display frame below.
    const worker = traversal?.worker;
    if (worker?.inflight && !worker.pending && !worker.sameFrame) {
      await worker.waitForFrame();
      if (flow.traversal !== traversal) { requestAnimationFrame(frame); return; }
    }
    // RAF timestamps can precede performance.now() taken during setup.
    // Start the simulation clock from the first RAF, never with a negative dt.
    profiler.beginFrame(now);
    const initialFrame = old === null;
    const frameMs = initialFrame ? 0 : Math.max(0, now - old);
    const workStart = performance.now();
    let workerWaitMs = 0;
    const dt = simClock.dt(frameMs / 1000);
    old = now;
    profiler.enter("프레임: 경로 기록");
    const { routeCaptureOwner = null, routeContext = null, routeContextKey = "" } = flow.beforeRouteFrame?.(traversal, dt, now) || {};
    profiler.exit();
    if (worker?.sameFrame) {
      if (worker.pending) worker.present(0);
      worker.submit(dt);
      if (worker.inflight) {
        const waiting = performance.now();
        await worker.waitForFrame();
        workerWaitMs = performance.now() - waiting;
        if (flow.traversal !== traversal) { requestAnimationFrame(frame); return; }
      }
    }
    // A loaded raid or shelter makes nothing new while it plays (creation-seal.js).
    if (traversal) creationSeal.open("raid");
    profiler.enter("시뮬레이션");
    const frozen = simulate(dt);
    profiler.exit();
    // The step may have ended the raid or swapped the map.
    const live = flow.traversal, world = flow.map;
    profiler.enter("프레임: fps 표시·GPU 기록");
    frameRateOverlay.frame(now, { paused: frozen && Boolean(live?.paused), dead: frozen && Boolean(live?.player.dead),
      detail: flow.coopRaid?.room.latencyLabel });
    if (render.gpuTimer) render.gpuTimer.frame(world, {
      map: world.id,
      mode: live ? (live.player.dead ? "dead" : live.paused ? "paused" : "raid")
        : "review",
      hidden: document.hidden,
      drawingBuffer: [canvas.width, canvas.height], revision: render.revision,
      aiPolicy: live?.ai?.decisionPolicy || null,
      investigateGunfire: Boolean(world.investigateGunfire),
      ...(routeContext ? { performanceRoute: routeContext } : {}),
    }, now, routeCaptureOwner);
    profiler.exit();
    const renderStart = frameDiagnostics ? performance.now() : 0;
    // A frozen world draws once, except a death: the body still falls
    // (combat/player-death.js) until the raid ends.
    const draw = !frozen || !wasFrozen || live?.player.dead || world !== lastDrawMap || render.revision !== lastDrawRevision;
    if (draw) {
      profiler.enter("렌더");
      flow.report?.track(now);
      render.render(live?.player.root.position);
      const mission = traversal?.mission?.view;
      if (mission?.exposure) {
        mission.exposure.take(render.camera, canvas);
        mission.exposure = null;
      }
      profiler.exit();
      lastDrawMap = world; lastDrawRevision = render.revision;
    }
    profiler.enter("프레임: 해상도 조절");
    render.updateResolution(frameMs, performance.now() - workStart, framePacer.budget(),
      draw && !frozen && !initialFrame && !simClock.manual && !document.hidden && world === map);
    profiler.exit();
    wasFrozen = frozen;
    const renderEnd = frameDiagnostics ? performance.now() : 0;
    profiler.enter("프레임: 경로 기록");
    flow.afterRouteFrame?.({ live, world, dt, now, render, session: live?.session, canvas, frameDiagnostics,
      routeContext, routeContextKey, routeCaptureOwner, initialFrame, frameMs,
      workStart: workStart + workerWaitMs, renderStart, renderEnd, draw, diagnostics, flow });
    profiler.exit();
    creationSeal.close();
    profiler.endFrame();
    requestAnimationFrame(frame);
  }
  return { resetTiming, simulate, start: () => requestAnimationFrame(frame) };
}
