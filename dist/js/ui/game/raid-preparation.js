import { READY_MEDIA, sortiePair } from "../../content/ready-media.js";
import { LOADING_MEDIA } from "../../content/loading-media.js";
import { settings } from "../../rules/settings/settings.js";
import { uiSound } from "../audio/ui-audio.js";
import { IrisWipe } from "../../engine/game/iris-wipe.js";

// Deploy iris (user, 2026-10-28): it closes onto the courier, bounces and
// shuts; the load runs on black with only its stage line; at spawn it opens
// on the courier with the same bounce. Steps are [radius px, seconds].
const IRIS_FOCUS = 130;
const IRIS_BOUNCE = [[IRIS_FOCUS * 0.8, 0.09], [IRIS_FOCUS * 1.12, 0.1], [IRIS_FOCUS, 0.08], [IRIS_FOCUS, 0.22]];
const IRIS_OUT = [[IRIS_FOCUS, 0.35], ...IRIS_BOUNCE, [0, 0.22]];
const IRIS_IN = () => [[IRIS_FOCUS, 0.3], ...IRIS_BOUNCE, [IrisWipe.full(), 0.45]];

/** Runs loads (functions returning promises), the screen's line counting
 * them: "label n/m", its bar from..to of the whole load. inOrder: one after
 * another (they depend on each other). */
export async function loadCounted(preparation, label, loads, inOrder = false, [from, to] = [0, 0]) {
  let done = 0;
  const show = () => preparation.screen?.setStage(`${label} ${done}/${loads.length}`,
    from + (to - from) * (loads.length ? done / loads.length : 1));
  show();
  const run = async (load) => { await load(); done++; show(); };
  if (inOrder) for (const load of loads) await run(load);
  else await Promise.all(loads.map(run));
}

// Buffer during the lift. Don't block the room start or the map on a video.
let departure = null;
export function warmFlight(crew = 1) {
  if (settings.general.motionSicknessRelief || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  if (departure?.crew === crew) return departure;
  const film = departure = document.createElement("video");
  film.crew = crew;
  film.className = "raid-preparation__art";
  film.muted = film.playsInline = true;
  film.setAttribute("aria-hidden", "true");
  film.preload = "auto";
  LOADING_MEDIA.flight(crew).then(url => {
    film.src = url;
    if (film.isConnected) film.play().catch(() => {});
  }, () => {});
  return film;
}

/** A loading-only input shield. Browser/system shortcuts remain available.
 * anchor (IrisWipe.anchor) is the courier to close the iris onto first;
 * closed resolves once the screen is black. */
export function showRaidPreparation(anchor = null, kit, job, crew = 1) {
  const overlay = document.createElement("div");
  overlay.className = "raid-preparation";
  overlay.tabIndex = -1;
  overlay.setAttribute("aria-label", "출격 준비");
  overlay.innerHTML = `<video class="raid-preparation__art" autoplay muted loop playsinline aria-hidden="true"></video><p class="raid-preparation__status" role="status" aria-live="polite" aria-atomic="true">맵 준비 중…</p><div class="raid-preparation__bar" aria-hidden="true"><i></i></div>`;
  const status = overlay.querySelector(".raid-preparation__status"), fill = overlay.querySelector(".raid-preparation__bar > i");
  const flight = kit?.deck && kit.jobs;
  if (flight) {
    overlay.classList.add("flight-loading");
    overlay.style.backgroundImage = `url("${READY_MEDIA.descent}")`;
    const pair = sortiePair(kit, job);
    overlay.insertAdjacentHTML("beforeend", `<div class="flight-strip">
      <div class="flight-manifest">
        ${pair.map((site, i) => `<span><i class="flight-id" data-route="${i}">${i ? "B" : "A"}</i>${site.name}</span>`).join("")}
      </div><div class="flight-progress"></div></div>`);
    status.textContent = "작전 지도 준비 중";
    overlay.querySelector(".flight-progress").append(status, fill.parentNode);
  }
  let shown = 0, stopWind;
  let art = overlay.querySelector(".raid-preparation__art");
  if (flight) {
    const launch = warmFlight(crew);
    if (launch) {
      art.replaceWith(launch);
      art = launch;
      departure = null;
      art.onplaying = () => {
        art.onplaying = null;
        uiSound("entryWind", .178);
        stopWind = uiSound("slipstream", .189);
      };
      art.onended = () => {
        if (!art.isConnected || hidden) return;
        art.currentTime = 4; // The chairs are already out. Repeat only the cloud run.
        art.play().catch(() => {});
      };
    }
  }
  const blockKey = event => {
    if (event.metaKey || event.ctrlKey || event.altKey ||
        ["F5", "F6", "F11", "F12"].includes(event.code)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  const blockPointer = event => {
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  const pointerEvents = ["pointerdown", "pointerup", "pointermove", "mousedown", "mouseup", "click", "dblclick", "contextmenu", "wheel"];
  window.addEventListener("keydown", blockKey, true);
  for (const type of pointerEvents)
    window.addEventListener(type, blockPointer, { capture: true, passive: false });
  document.body.append(overlay);
  // A buffered video can already be past canplay before joining the DOM.
  if (flight && art.onplaying && art.src) art.play().catch(() => {});
  overlay.focus({ preventScroll: true });
  let closed = Promise.resolve();
  if (anchor) {
    overlay.classList.add("clear");
    const iris = new IrisWipe(overlay);
    closed = iris.play(IRIS_OUT, anchor).then(() => {
      overlay.classList.remove("clear");
      iris.dispose();
    });
  }
  let hidden = false, opening = null;
  return {
    closed,
    // progress: the whole load done so far (0-1), its bar never going back.
    setStage(text, progress = null) {
      if (hidden) return;
      // Keep the actual progress and network wait, without cycling the
      // names and counts of individual asset files in the flight strip.
      const label = !flight || progress == null ? text : progress < .36 ? "대기권 진입 중" :
        progress < .95 ? "강하 지점 확인 중" : text;
      if (status.textContent !== label) status.textContent = label;
      if (progress === null || progress <= shown) return;
      shown = Math.min(1, progress);
      fill.style.width = `${(shown * 100).toFixed(1)}%`;
    },
    // Before the last paints under the shield: the video goes and, for a
    // screen that opens with the iris (iris), the screen takes the shape it
    // opens in (clear, a primed iris): all black, its line and bar gone too.
    // Changed only as the screen lifted, they cost the first raid frame
    // 30-110 ms: the video's DirectComposition layer commit (29 ms), a
    // compositor pipeline for the new layers (38 ms), and the line and bar
    // taken away (80-110 ms) (RX 7900 GRE, Chrome 158, 2026-12-06).
    endArt(iris = true) {
      art.onplaying = art.onended = null;
      art.pause();
      // Keep the last frame as a still while the hardware video layer
      // detaches. Falling back to the cabin here used to flash the lobby.
      if (flight && art.readyState >= 2) {
        const still = document.createElement("canvas");
        still.width = art.videoWidth;
        still.height = art.videoHeight;
        still.className = art.className;
        still.getContext("2d").drawImage(art, 0, 0);
        art.replaceWith(still);
        overlay.classList.add("flight-arrival");
      } else art.remove();
      if (!iris || hidden || opening) return;
      overlay.classList.add("clear");
      opening = new IrisWipe(overlay, 0);
      opening.prime();
    },
    // The screen's element: the shield the warm paints let 2% through.
    element: overlay,
    // anchor: open the iris on the courier; without it the screen just goes.
    hide(anchor = null) {
      if (hidden) return;
      hidden = true;
      art.onplaying = art.onended = null;
      stopWind?.();
      window.removeEventListener("keydown", blockKey, true);
      for (const type of pointerEvents)
        window.removeEventListener(type, blockPointer, true);
      art.pause();
      if (flight && !anchor && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
        fill.style.width = "100%";
        overlay.inert = true;
        overlay.style.pointerEvents = "none";
        overlay.animate({ opacity: [1, 0] }, { duration: 245, easing: "ease-out" }).onfinish = () => overlay.remove();
        return;
      }
      if (!anchor) return overlay.remove();
      // lifted: play shows through the opening iris. "clear" alone is not
      // that: endArt's primed iris is still all black under the first draw.
      overlay.classList.add("clear", "lifted");
      overlay.style.pointerEvents = "none";
      const iris = opening ?? new IrisWipe(overlay, 0);
      iris.play(IRIS_IN(), anchor).then(() => overlay.remove());
    },
  };
}
