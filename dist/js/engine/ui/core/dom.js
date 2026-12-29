// Preserve live DOM as the source of truth when another writer clears a label.
export function setText(element, text) {
  if (element.textContent !== text) element.textContent = text;
}
// Chrome restyles an element whose attribute is set again to the same value,
// so per-frame UI writes `hidden` (and inline style values) only on a change.
export function setHidden(element, hidden) {
  if (element.hidden !== hidden) element.hidden = hidden;
}
// The value last written is kept (a read back is the browser's normal form,
// e.g. "translate(-50%, -50%)", not the string written).
const written = new WeakMap();
export function setStyle(element, key, value) {
  let values = written.get(element);
  if (!values) written.set(element, values = {});
  if (values[key] === value && element.style[key] !== "") return;
  values[key] = value;
  element.style[key] = value;
}

// A flat left / round right fill inside a clipped track. Equal corner radii
// use Chrome's simple rounded-rect raster path; mixed zero/nonzero corners
// first stall when damage exposes the right end. Hide the extra left cap
// outside the track, retaining the original visible outline even when narrow.
export function setBarFill(element, percent, radius) {
  const r = Math.max(0, radius), end = Math.max(0, Math.min(100, percent));
  const left = -r + "px", width = `calc(${end}% + ${r}px)`, rounding = r + "px";
  if (element.style.left !== left) element.style.left = left;
  if (element.style.width !== width) element.style.width = width;
  if (element.style.borderRadius !== rounding) element.style.borderRadius = rounding;
}

// Clear a status icon clockwise from 12 o'clock. Rasterize this tiny mask on
// the CPU: conic gradients and GPU vector paths stall on first use on 780M.
// Intersect the moving ray with the square, retaining every remaining corner.
const SWEEP_CORNERS = [[100, 0], [100, 100], [0, 100], [0, 0]], sweeps = new WeakMap();
export function setCooldownSweep(element, elapsed) {
  let sweep = sweeps.get(element);
  const overlay = sweep?.overlay ?? element.querySelector("i");
  if (!sweep || sweep.canvas.parentNode !== overlay) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 100;
    canvas.setAttribute("aria-hidden", "true");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    overlay.append(canvas);
    sweep = { overlay, canvas, ctx, fraction: null };
    sweeps.set(element, sweep);
  }
  const fraction = Math.round(Math.max(0, Math.min(1, elapsed)) * 1000) / 1000;
  if (sweep.fraction === fraction) return;
  sweep.fraction = fraction;
  const { ctx } = sweep;
  ctx.clearRect(0, 0, 100, 100);
  if (fraction >= 1) return;
  ctx.fillStyle = "#000a";
  if (fraction <= 0) { ctx.fillRect(0, 0, 100, 100); return; }
  const angle = fraction * Math.PI * 2, x = Math.sin(angle), y = -Math.cos(angle),
    edge = 50 / Math.max(Math.abs(x), Math.abs(y));
  ctx.beginPath();
  ctx.moveTo(50, 50);
  ctx.lineTo(50 + x * edge, 50 + y * edge);
  for (let i = 0; i < SWEEP_CORNERS.length; i++)
    if (fraction < (1 + i * 2) / 8) ctx.lineTo(...SWEEP_CORNERS[i]);
  ctx.lineTo(50, 0);
  ctx.closePath();
  ctx.fill();
}

// Interaction prompts as Duckov-style pills, the same look as the world loot
// label: "F · 문 열기" becomes the label with a key chip after it; "a  /  b"
// becomes two pills. Text without a leading key stays a plain pill.
const prompts = new WeakMap();
const KEYED = /^([^\s\d가-힣][^\s가-힣]{0,5}) · (.+)$/;
const DIVIDER = "  /  ";
function promptPill(element) {
  const pill = document.createElement("span"), key = document.createElement("kbd"), label = document.createTextNode("");
  pill.className = "prompt-pill";
  pill.hidden = true;
  pill.append(label, key);
  element.append(pill);
  return { pill, label, key };
}
export function preparePrompt(element, reserve = 4) {
  prompts.set(element, Array.from({ length: reserve }, () => promptPill(element)));
}
export function setPrompt(element, text) {
  if (element.dataset.prompt === text) return;
  element.dataset.prompt = text;
  if (!prompts.has(element)) preparePrompt(element);
  const slots = prompts.get(element);
  let start = 0, i = 0;
  while (start < text.length) {
    const end = text.indexOf(DIVIDER, start);
    const part = end < 0 ? text.slice(start) : text.slice(start, end);
    const keyed = KEYED.exec(part), entry = slots[i] ||= promptPill(element);
    entry.pill.hidden = false;
    const label = keyed ? keyed[2] : part;
    if (entry.label.data !== label) entry.label.data = label;
    entry.key.hidden = !keyed;
    if (keyed) setText(entry.key, keyed[1]);
    i++;
    if (end < 0) break;
    start = end + DIVIDER.length;
  }
  for (; i < slots.length; i++) if (!slots[i].pill.hidden) slots[i].pill.hidden = true;
}
