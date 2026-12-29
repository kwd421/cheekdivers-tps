import { TITLE_MEDIA } from "../../content/media.js";
// The title logo's 볼 drawn again over the key art's (user 2026-11-07): skin
// coloured with Trickcal cheeks (flat #FBA5A0 ovals, three #F08C8C slashes,
// skin #FFE7E1, sampled from the game's art), and its right cheek stretches
// like dough as it is pulled (a drag anywhere), snapping back on release, as
// Trickcal starts with "볼을 잡아당겨서 시작하기". Only a pull that starts on the
// 볼 counts (user 2026-11-13); a bare click just wobbles it.
const NS = "http://www.w3.org/2000/svg";
const { skin: SKIN, blush: BLUSH, hatch: HATCH } = TITLE_MEDIA.cheek;
// The glyph (CALL-OF-TRICK-soft-surround SVG, group "bol", its own units) and
// where it sits on the 1672 x 941 key art (measured from the art's yellow).
const GLYPH = TITLE_MEDIA.logo;
const { width: ART_W, height: ART_H, at: AT } = TITLE_MEDIA.cheek;
// Cheek centres (glyph units); the right one is the one pulled.
const LEFT = { x: 80, y: 146 }, RIGHT = { x: 190, y: 132 };
// Pull, by Trickcal's lobby pull (Erpin's cheek, user 2026-11-07): it comes
// out about a cheek's width past the face at most (REACH glyph units from its
// place, rubber band), staying thick (ROOT / TIP radii). Chewy: the cheek
// follows the hand on a spring (FOLLOW: rate, damping) and rings out when let
// go (SNAP), thinning as it moves fast.
const REACH = 115, ROOT = 37, TIP = 33, FOLLOW = [26, 0.55], SNAP = [22, 0.3];

const cheek = (x, y) => `<ellipse cx="${x}" cy="${y}" rx="33" ry="23" fill="${BLUSH}" filter="url(#title-cheek-soft)"/>` +
  `<path d="M${x - 14} ${y - 6}l-5 12 M${x} ${y - 7}l-5 12 M${x + 14} ${y - 8}l-5 12" stroke="${HATCH}" ` +
  `stroke-width="4.5" stroke-linecap="round" fill="none" filter="url(#title-cheek-soft)"/>`;
const f = (n) => n.toFixed(1);

// The dough from a root circle (radius ROOT at RIGHT) to a tip circle
// (centre RIGHT + offset), pinched at the waist; null when hardly pulled.
function doughPath(offset, thin = 0) {
  const len = Math.hypot(offset.x, offset.y);
  if (len <= 2) return null;
  const s = Math.min(1, len / REACH), ux = offset.x / len, uy = offset.y / len, nx = -uy, ny = ux;
  const tx = RIGHT.x + offset.x, ty = RIGHT.y + offset.y, tip = (TIP - 4 * s) * (1 - thin);
  const mx = RIGHT.x + ux * len * 0.55, my = RIGHT.y + uy * len * 0.55;
  const waist = (ROOT + (tip - ROOT) * 0.55) * (1 - 0.12 * s - thin);
  const p = (x, y) => `${f(x)} ${f(y)}`;
  // One side (k = 1 or -1) root to tip; `back` walks it tip to root.
  const side = (k) => [
    [RIGHT.x + k * nx * ROOT, RIGHT.y + k * ny * ROOT],
    [RIGHT.x + k * nx * ROOT + ux * len * 0.3, RIGHT.y + k * ny * ROOT + uy * len * 0.3],
    [mx + k * nx * waist - ux * len * 0.15, my + k * ny * waist - uy * len * 0.15],
    [mx + k * nx * waist, my + k * ny * waist],
    [mx + k * nx * waist + ux * len * 0.15, my + k * ny * waist + uy * len * 0.15],
    [tx + k * nx * tip - ux * tip * 0.5, ty + k * ny * tip - uy * tip * 0.5],
    [tx + k * nx * tip, ty + k * ny * tip],
  ];
  const a = side(1), b = side(-1).reverse();
  return `M${p(...a[0])}C${p(...a[1])} ${p(...a[2])} ${p(...a[3])}C${p(...a[4])} ${p(...a[5])} ${p(...a[6])}` +
    `A${f(tip)} ${f(tip)} 0 0 0 ${p(...b[0])}C${p(...b[1])} ${p(...b[2])} ${p(...b[3])}C${p(...b[4])} ${p(...b[5])} ${p(...b[6])}` +
    `A${ROOT} ${ROOT} 0 0 0 ${p(...a[0])}Z`;
}

export function createTitleCheek(screen) {
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("class", "title-screen__cheek");
  svg.setAttribute("viewBox", `0 0 ${ART_W} ${ART_H}`);
  svg.setAttribute("preserveAspectRatio", "xMidYMid slice");
  // The logo's soft black surround (its own filter) on the dough only: the art
  // already has the glyph's. The glyph is stroked in skin over the art's edge.
  svg.innerHTML = `<defs>
    <filter id="title-cheek-shadow" x="-50%" y="-50%" width="200%" height="200%" color-interpolation-filters="sRGB">
      <feGaussianBlur in="SourceAlpha" stdDeviation="9" result="w"/><feFlood flood-opacity="0.6"/><feComposite in2="w" operator="in" result="ws"/>
      <feGaussianBlur in="SourceAlpha" stdDeviation="2.5" result="n"/><feFlood flood-opacity="0.65"/><feComposite in2="n" operator="in" result="ns"/>
      <feMerge><feMergeNode in="ws"/><feMergeNode in="ns"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
    <filter id="title-cheek-soft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="1.6"/></filter>
    <clipPath id="title-cheek-clip"><path d="${GLYPH.bieup}" clip-rule="evenodd"/></clipPath></defs>
    <g transform="translate(${AT.x} ${AT.y}) scale(${AT.scale})">
      <path data-dough fill="${SKIN}" filter="url(#title-cheek-shadow)"/>
      <g fill="${SKIN}" stroke="${SKIN}" stroke-width="7" stroke-linejoin="round">
        <path d="${GLYPH.bieup}" fill-rule="evenodd"/>${GLYPH.rest.map((d) => `<path d="${d}"/>`).join("")}</g>
      <g clip-path="url(#title-cheek-clip)">${cheek(LEFT.x, LEFT.y)}<g data-rest>${cheek(RIGHT.x, RIGHT.y)}</g></g>
      <g data-pulled visibility="hidden">${cheek(0, 0)}</g></g>`;
  screen.append(svg);
  const dough = svg.querySelector("[data-dough]"), rest = svg.querySelector("[data-rest]"),
    pulled = svg.querySelector("[data-pulled]");
  let offset = { x: 0, y: 0 }, grab = null, frame = 0;

  // The cheek pulled `offset` (glyph units) from its place; its blush rides
  // near the tip, stretched along the pull.
  let velocity = { x: 0, y: 0 }, target = { x: 0, y: 0 };
  const draw = () => {
    const thin = Math.min(0.18, Math.hypot(velocity.x, velocity.y) / 4000);
    const d = doughPath(offset, thin), len = Math.hypot(offset.x, offset.y);
    rest.setAttribute("visibility", d ? "hidden" : "visible");
    pulled.setAttribute("visibility", d ? "visible" : "hidden");
    dough.setAttribute("d", d || "");
    if (!d) return;
    const s = Math.min(1, len / REACH);
    pulled.setAttribute("transform", `translate(${f(RIGHT.x + offset.x * 0.75)} ${f(RIGHT.y + offset.y * 0.75)}) ` +
      `rotate(${f(Math.atan2(offset.y, offset.x) * 180 / Math.PI)}) scale(${f(1 + 0.25 * s)} ${f(1 - thin)})`);
  };
  // Screen pixels to glyph units: the art covers the screen (object-fit: cover).
  const units = () => 1 / (Math.max(innerWidth / ART_W, innerHeight / ART_H) * AT.scale);
  // One spring toward `target` (rate w, damping z) each frame; `until`
  // ends it (true: stop).
  const spring = ([w, z], until, done) => {
    cancelAnimationFrame(frame);
    let last = performance.now();
    const start = last;
    const tick = (now) => {
      const dt = Math.min(0.033, (now - last) / 1000);
      last = now;
      for (const k of ["x", "y"]) {
        velocity[k] += (w * w * (target[k] - offset[k]) - 2 * z * w * velocity[k]) * dt;
        offset[k] += velocity[k] * dt;
      }
      draw();
      if (until((now - start) / 1000)) done?.();
      else frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
  };
  // Back to rest, ringing out like dough; done once it has settled.
  const snap = (done) => {
    target = { x: 0, y: 0 };
    spring(SNAP, (t) => t > 1.2 || (t > 0.2 && Math.hypot(offset.x, offset.y) < 3 && Math.hypot(velocity.x, velocity.y) < 60),
      () => { offset = { x: 0, y: 0 }; velocity = { x: 0, y: 0 }; draw(); done?.(); });
  };
  // Whether a screen point is on the 볼 (its glyph's box, a little wider).
  const glyph = svg.querySelector("g[transform]");
  const hits = (x, y) => {
    const r = glyph.getBoundingClientRect(), pad = Math.max(r.width, r.height) * 0.15;
    return x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad;
  };
  return {
    // false when the press is off the 볼.
    grab(x, y) {
      if (!hits(x, y)) return false;
      grab = { x, y }; target = { ...offset }; spring(FOLLOW, () => !grab);
      return true;
    },
    drag(x, y) {
      if (!grab) return;
      const u = units(), dx = (x - grab.x) * u, dy = (y - grab.y) * u, raw = Math.hypot(dx, dy);
      const len = REACH * (1 - Math.exp(-raw / REACH));
      target = raw ? { x: dx / raw * len, y: dy / raw * len } : { x: 0, y: 0 };
    },
    // Let go: snap back; pulled out (true), done once it has settled.
    release(done) {
      grab = null;
      const pulled = Math.hypot(offset.x, offset.y) > 20;
      snap(pulled ? done : null);
      return pulled;
    },
  };
}
