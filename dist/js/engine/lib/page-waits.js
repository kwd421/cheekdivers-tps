// Waits that keep going in a background tab. A hidden page gets no
// requestAnimationFrame and its timers are throttled (to 1 s, later to once a
// minute in Chrome), so loading parked on either stopped until the player came
// back (user 2026-11-21). In front these are the plain rAF/setTimeout waits;
// hidden, a paint wait yields one task (MessageChannel, not throttled) and a
// delay runs on a worker's timer (not throttled either).

const channel = typeof MessageChannel === "function" ? new MessageChannel() : null;
const yields = [];
if (channel) {
  channel.port1.onmessage = () => yields.shift()?.();
  // Node (tests): an open port would keep the process alive; browsers have no unref.
  channel.port1.unref?.();
}

/** One task later, unthrottled. */
export function yieldTask() {
  return new Promise(resolve => {
    if (!channel) return setTimeout(resolve, 0);
    yields.push(resolve);
    channel.port2.postMessage(0);
  });
}

/** The next animation frame's time, or performance.now() one task later when
 * the page is (or becomes) hidden: nothing is painted then anyway. */
export function nextPaint() {
  if (document.hidden) return yieldTask().then(() => performance.now());
  return new Promise(resolve => {
    const done = (now) => {
      cancelAnimationFrame(frame);
      document.removeEventListener("visibilitychange", hidden);
      resolve(now);
    };
    const hidden = () => { if (document.hidden) done(performance.now()); };
    const frame = requestAnimationFrame(done);
    document.addEventListener("visibilitychange", hidden);
  });
}

let timerWorker = null, nextTimer = 0;
const timers = new Map();
function workerTimer(ms) {
  if (!timerWorker) {
    timerWorker = new Worker(URL.createObjectURL(new Blob(
      ["onmessage = (e) => setTimeout(() => postMessage(e.data.id), e.data.ms);"], { type: "text/javascript" })));
    timerWorker.onmessage = (e) => { timers.get(e.data)?.(); timers.delete(e.data); };
  }
  return new Promise(resolve => {
    const id = ++nextTimer;
    timers.set(id, resolve);
    timerWorker.postMessage({ id, ms });
  });
}

/** setTimeout(ms) in front; a worker's timer while the page is hidden (the
 * rest of the wait moves there when the page hides during it). */
export function delay(ms) {
  if (typeof Worker !== "function") return new Promise(resolve => setTimeout(resolve, ms));
  if (document.hidden) return workerTimer(ms);
  const end = performance.now() + ms;
  return new Promise(resolve => {
    const done = () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", hidden);
      resolve();
    };
    const hidden = () => {
      if (!document.hidden) return;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", hidden);
      workerTimer(Math.max(0, end - performance.now())).then(resolve);
    };
    const timer = setTimeout(done, ms);
    document.addEventListener("visibilitychange", hidden);
  });
}
