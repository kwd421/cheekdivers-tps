import { EMOTES } from "../../content/anim/chibi-humanoid.js";

const slice = Math.PI / 4, dead = 24;
export function wheelSlot(x, y) {
  if (x*x + y*y < dead*dead) return 0;
  return 1 + (Math.round(Math.atan2(x, -y) / slice) + 8) % 8;
}

// One pastry, nine expressions. All coordinates below are local to its sticker.
const dot = '<ellipse rx="3.2" ry="4.8" fill="#4e3035" stroke="none"/>';
const happy = '<path d="M-4 1Q0-6 4 1"/>';
const sleepy = '<path d="M-4-1Q0 4 4-1"/>';
const star = '<path fill="#ffcb40" d="M0-8 2-3 8-2 4 2 5 8 0 5-5 8-4 2-8-2-2-3Z"/>';
const win = '<path d="M-4-3 3 0-4 3"/>';
const mouth = '<path fill="#e67360" d="M-5 6Q0 8 5 6C5 15-5 15-5 6Z"/>';
const smile = '<path d="M-4 6Q0 11 4 6"/>';
const paw = '<ellipse rx="6" ry="8" fill="#ffedbd"/>';
const stickers = [
  [happy, happy, mouth, '<path d="M20-17V-30L33-33V-20M20-17h-2m15-3h-2" stroke="#fff" stroke-width="6"/><path stroke="#ef8269" d="M20-17V-30L33-33V-20M20-17h-2m15-3h-2"/>', -9],
  [dot, happy, mouth, '<g transform="translate(29 -1) rotate(23)">'+paw+'</g><path stroke="#fff4b6" d="M30-18l3-5m2 10 6-2"/>', -10],
  [dot, dot, smile, '<path fill="#74c6c6" d="M-21-10Q-17-34 17-22L22-11Q18-16-21-10Z"/><path fill="#fff0c2" d="M31-2Q23-14 14-13C7-13 8-6 13-6L25 1Q32 4 31-2Z"/>', 1],
  [happy, happy, mouth, '<g transform="translate(-6 17) rotate(21)">'+paw+'</g><g transform="translate(6 17) rotate(-21)">'+paw+'</g><path stroke="#ffca57" d="M-30 7l-5-1m9 9-5 3m60-8 5-2m-9 9 4 3"/>', 5],
  [star, star, mouth, '<g transform="translate(-26 -6) rotate(-24)">'+paw+'</g><g transform="translate(26 -6) rotate(24)">'+paw+'</g><path stroke="#fff19c" d="M-34-19l-3-6m72 6 3-6"/>', -5],
  [sleepy, sleepy, smile, '<path stroke="#fff" d="M-27-10q-3 6-1 11m56-11q3 6 1 11"/>', 0],
  [dot, dot, '<ellipse rx="3" ry="3" cy="7"/>', '<path stroke="#ffe085" stroke-width="5" d="M17-23c1-10 15-8 13 0-1 4-6 4-6 9m0 7v.1"/>', 13],
  [win, '<g transform="scale(-1 1)">'+win+'</g>', '<path d="M-3 9Q0 5 3 9"/>', '<path stroke="#5b2733" stroke-width="11" d="M-9 6 9 22M-9 22 9 6"/><path stroke="#ff7168" stroke-width="6" d="M-9 6 9 22M-9 22 9 6"/>', -6],
  [happy, dot, mouth, '<path fill="#fff1bd" d="M19 12Q15 7 18 3L17-5Q17-11 22-8L25-1 30-9Q36-11 35-5L30 4Q34 12 26 14Z"/>', -12],
];
function sticker(i) {
  const [left,right,lip,extra,tilt] = stickers[i];
  return `<g transform="rotate(${tilt})" fill="none" stroke="#54313b" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round">
    <path fill="#fff" stroke="#fff" stroke-width="6" d="M-22 0C-24-27 21-29 22-1Q31 16 7 19H-5Q-31 19-22 0Z"/>
    <path fill="#ffcf71" d="M-22 0C-24-27 21-29 22-1Q31 16 7 19H-5Q-31 19-22 0Z"/>
    <ellipse fill="#fff0be" stroke="none" cy="1" rx="20" ry="15"/>
    <path d="M-11-15Q-5-19 2-18" stroke="#fffbdf"/>
    <g transform="translate(0 ${i===5?7:0})">
      <path stroke="#ff9690" stroke-width="5" d="M-17 5h4m26 0h4"/>
      <g transform="translate(-9 0)">${left}</g><g transform="translate(9 0)">${right}</g>${lip}
    </g>${extra}</g>`;
}
function sector(i) {
  const deg = (i-1)*45;
  const face = `<g class="ew-face">${sticker(i)}</g>`;
  return !i ? `<g class="ew-slot"><circle class="ew-pad" r="70"/><g transform="scale(1.44)">${face}</g></g>` :
    `<g class="ew-slot" transform="rotate(${deg})">
       <path class="ew-pad" d="M-63.6-162A174 174 0 0 1 63.6-162L27-72A77 77 0 0 0-27-72Z"/>
       <path class="ew-rim" fill="none" d="M-53-154A163 163 0 0 1 53-154"/>
       <g transform="translate(0 -119) rotate(${-deg})">${face}</g></g>`;
}

// Relative motion works under pointer lock and with a visible cursor. Do not
// unlock the game or feed any of these counts back to the camera on key-up.
export class EmoteWheel {
  constructor(allowed, play) {
    this.allowed = allowed;
    this.play = play;
    const el = this.el = document.createElement("div");
    el.className = "emote-wheel";
    el.hidden = true;
    el.innerHTML = `<svg viewBox="-188 -188 376 376" aria-hidden="true">
      <circle r="180" fill="#112034" fill-opacity=".71" stroke="#ffe6aa" stroke-width="1.7"/>
      ${EMOTES.map(m=>sector(m.slot)).join("")}
      <circle class="ew-pointer" r="5" fill="#fff8d7" stroke="#54313b" stroke-width="2"/>
    </svg><b role="status"></b>`;
    this.label = el.lastElementChild;
    this.pointer = el.querySelector(".ew-pointer");
    this.slots = el.querySelectorAll(".ew-slot");
    document.body.append(el);
    this.move = e => {
      e.stopPropagation();
      const x = this.x + e.movementX, y = this.y + e.movementY;
      const gain = Math.min(1, 84 / Math.max(1, Math.hypot(x, y)));
      this.x = x*gain;
      this.y = y*gain;
      this.paint(wheelSlot(this.x, this.y));
    };
    this.dismiss = () => this.close();
    this.cancelClick = e => { e.stopPropagation(); e.preventDefault(); this.close(); };
  }
  get active() { return !this.el.hidden; }
  open() {
    if (this.active || !this.allowed()) return;
    this.el.hidden = false;
    this.x = this.y = 0;
    this.paint(0);
    window.addEventListener("pointermove", this.move, true);
    window.addEventListener("mousedown", this.cancelClick, true);
    window.addEventListener("blur", this.dismiss);
    document.addEventListener("visibilitychange", this.dismiss);
    document.addEventListener("pointerlockchange", this.dismiss);
  }
  paint(slot) {
    if (slot !== this.slot) {
      this.slots[this.slot]?.classList.remove("selected");
      this.slots[slot].classList.add("selected");
      this.label.textContent = EMOTES[slot].label;
      this.slot = slot;
    }
    this.pointer.setAttribute("visibility", slot ? "visible" : "hidden");
    this.pointer.setAttribute("transform", `translate(${this.x} ${this.y})`);
  }
  close(confirm = false) {
    if (!this.active) return;
    this.el.hidden = true;
    window.removeEventListener("pointermove", this.move, true);
    window.removeEventListener("mousedown", this.cancelClick, true);
    window.removeEventListener("blur", this.dismiss);
    document.removeEventListener("visibilitychange", this.dismiss);
    document.removeEventListener("pointerlockchange", this.dismiss);
    if (confirm && this.allowed()) this.play(EMOTES[this.slot]);
  }
  onDestroy() { this.dispose(); }
  dispose() { this.close(); this.el.remove(); }
}
