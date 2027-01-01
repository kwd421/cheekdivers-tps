import { EMOTES } from "../../content/anim/chibi-humanoid.js";

const pages = ["동작", "표정"], perPage = 9;
const dead = 24;
export function wheelSlot(x, y, count = 8) {
  if (x*x + y*y < dead*dead) return 0;
  return 1 + (Math.round(Math.atan2(x, -y) * count/(2*Math.PI)) + count) % count;
}

// One pastry per gesture. All coordinates below are local to its sticker.
const dot = '<ellipse rx="3.2" ry="4.8" fill="#4e3035" stroke="none"/>';
const happy = '<path d="M-4 1Q0-6 4 1"/>';
const sleepy = '<path d="M-4-1Q0 4 4-1"/>';
const star = '<path fill="#ffcb40" d="M0-8 2-3 8-2 4 2 5 8 0 5-5 8-4 2-8-2-2-3Z"/>';
const win = '<path d="M-4-3 3 0-4 3"/>';
const mouth = '<path fill="#e67360" d="M-5 6Q0 8 5 6C5 15-5 15-5 6Z"/>';
const smile = '<path d="M-4 6Q0 11 4 6"/>';
const paw = '<ellipse rx="6" ry="8" fill="#ffedbd"/>';
const spiral = '<path d="M-5 1a5 5 0 1 1 5 4c-6 0-5-8 0-7q3 1 0 3" stroke-width="2"/>';
const gasp = '<ellipse cy="9" rx="4" ry="5" fill="#e67360"/>';
const raised = '<path d="M-5-3 0 0 4-2"/>';
const stickers = [
  [happy, happy, mouth, '<path d="M20-17V-30L33-33V-20M20-17h-2m15-3h-2" stroke="#fff" stroke-width="6"/><path stroke="#ef8269" d="M20-17V-30L33-33V-20M20-17h-2m15-3h-2"/>', -9],
  [dot, happy, mouth, '<g transform="translate(29 -1) rotate(23)">'+paw+'</g><path stroke="#fff4b6" d="M30-18l3-5m2 10 6-2"/>', -10],
  [dot, dot, smile, '<path fill="#74c6c6" d="M-21-10Q-17-34 17-22L22-11Q18-16-21-10Z"/><path fill="#fff0c2" d="M31-2Q23-14 14-13C7-13 8-6 13-6L25 1Q32 4 31-2Z"/>', 1],
  [happy, happy, mouth, '<g transform="translate(-6 17) rotate(21)">'+paw+'</g><g transform="translate(6 17) rotate(-21)">'+paw+'</g><path stroke="#ffca57" d="M-30 7l-5-1m9 9-5 3m60-8 5-2m-9 9 4 3"/>', 5],
  [star, star, mouth, '<g transform="translate(-26 -6) rotate(-24)">'+paw+'</g><g transform="translate(26 -6) rotate(24)">'+paw+'</g><path stroke="#fff19c" d="M-34-19l-3-6m72 6 3-6"/>', -5],
  [sleepy, sleepy, smile, '<path stroke="#fff" d="M-27-10q-3 6-1 11m56-11q3 6 1 11"/>', 0],
  [dot, dot, '<ellipse rx="3" ry="3" cy="7"/>', '<path stroke="#ffe085" stroke-width="5" d="M17-23c1-10 15-8 13 0-1 4-6 4-6 9m0 7v.1"/>', 13],
  [dot,win,mouth, '<path fill="#fff1bd" d="M17 12V4q0-5 5-4v-11c0-5 6-5 6 0V0q7-1 6 6v6q-6 7-17 0Z"/><path stroke="#ffe47c" d="m19-17-3-3m14 2 3-4"/>', -9],
  [happy, dot, mouth, '<path fill="#fff1bd" d="M19 12Q15 7 18 3L17-5Q17-11 22-8L25-1 30-9Q36-11 35-5L30 4Q34 12 26 14Z"/>', -12],
  [win,dot,smile, '<g transform="translate(-24 -14) rotate(-22)">'+star+'</g>',9],
  [sleepy,sleepy,smile, '<path d="M-14 14q14 12 28 0"/><g transform="translate(23 -13)">'+star+'</g>', -6],
  [dot,dot,gasp, '<path d="M-14-10q4-5 8-2m11 0q5-3 9 2"/><path stroke="#ffdf67" stroke-width="4" d="m22-13 6-5m-14-3 2-9m11 25 6-1"/>', 8],
  [raised,raised,'<path d="M-6 10q6-6 12 0"/>', '<path d="m-15-9 9 4m10 0 9-4"/><path stroke="#ff725a" stroke-width="3.8" d="M15-23q0 6-6 6m12-6q0 6 6 6m-18 6q6 0 6 6m12-6q-6 0-6 6"/>',-7],
  [spiral,spiral,gasp,'<path stroke="#ffe47c" d="M-23-9Q-33-24-4-25T24-10"/><g transform="translate(16 -23) scale(.76)">'+star+'</g>',11],
  [sleepy,sleepy,gasp,'<path stroke="#b2ebff" stroke-width="4" d="M15-15h7l-7 7h7m2-20h10L24-18h10"/>',13],
  [sleepy,sleepy,'<path d="M-5 9Q0 4 5 9"/>','<path fill="#8bdeff" d="M-13 3q-9 13 0 13t0-13Z"/>',5],
  [happy,happy,mouth,'<path stroke="#c4f9ff" stroke-width="5" d="m-21-3-8 5m50-5 8 5"/><path stroke="#ffeb9d" d="m24-17 4-6m-53 6-4-6"/>',-12],
  [sleepy,dot,smile,'<g transform="translate(-14 10) rotate(17)">'+paw+'</g><g transform="translate(14 10) rotate(-17)">'+paw+'</g><path fill="#ff797e" d="M13-21q3-9 8-5 8-4 9 3t-13 11Z"/>',9],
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
function sector(slot, i = slot % perPage, degrees = 45) {
  const deg = (i-1)*degrees;
  const large = degrees === 90;
  const face = `<g class="ew-face">${sticker(slot)}</g>`;
  return !i ? `<g class="ew-slot"><circle class="ew-pad" r="70"/><g transform="scale(1.44)">${face}</g></g>` :
    `<g class="ew-slot" transform="rotate(${deg})">
       <path class="ew-pad" d="${large ? "M-120-126A174 174 0 0 1 120-126L52-57A77 77 0 0 0-52-57Z" : "M-63.6-162A174 174 0 0 1 63.6-162L27-72A77 77 0 0 0-27-72Z"}"/>
       <path class="ew-rim" fill="none" d="M-53-154A163 163 0 0 1 53-154"/>
       <g transform="translate(0 -119) rotate(${-deg})">${face}</g></g>`;
}

// Relative motion works under pointer lock and with a visible cursor. Do not
// unlock the game or feed any of these counts back to the camera on key-up.
export class EmoteWheel {
  constructor(allowed, play, loadMount) {
    this.loadMount = loadMount;
    this.allowed = allowed;
    this.play = play;
    const el = this.el = document.createElement("div");
    el.className = "emote-wheel";
    el.hidden = true;
    el.innerHTML = `<svg viewBox="-188 -188 376 376" aria-hidden="true">
      <circle r="180" fill="#112034" fill-opacity=".71" stroke="#ffe6aa" stroke-width="1.7"/>
      ${pages.map((name,i)=>`<g class="ew-page" display="none">${EMOTES.slice(i*perPage,(i+1)*perPage).map(m=>sector(m.slot)).join("")}</g>`).join("")}
      <g class="ew-mount" display="none"></g>
      <circle class="ew-pointer" r="5" fill="#fff8d7" stroke="#54313b" stroke-width="2"/>
    </svg>
    <span class="ew-pages">${pages.map(name=>`<span>${name}</span>`).join('<i aria-label="마우스 휠로 전환"></i>')}</span>
    <b role="status"></b>`;
    this.mount = el.querySelector(".ew-mount");
    this.groups = el.querySelectorAll(".ew-page");
    this.tabs = el.querySelectorAll(".ew-pages span");
    this.label = el.lastElementChild;
    this.pointer = el.querySelector(".ew-pointer");
    this.mainSlots = this.slots = el.querySelectorAll(".ew-slot");
    this.options = EMOTES;
    document.body.append(el);
    this.move = e => {
      e.stopPropagation();
      const x = this.x + e.movementX, y = this.y + e.movementY;
      const gain = Math.min(1, 84 / Math.max(1, Math.hypot(x, y)));
      this.x = x*gain;
      this.y = y*gain;
      this.paint(wheelSlot(this.x, this.y, this.count));
    };
    this.scroll = e => {
      e.stopPropagation();
      e.preventDefault();
      if (!e.deltaY || this.options !== EMOTES) return;
      // A trackpad sends a burst of tiny events followed by inertia.
      const dir = Math.sign(e.deltaY);
      if (dir !== this.dir || e.timeStamp - this.last > 130) this.scrollY = 0;
      this.last = e.timeStamp;
      this.dir = dir;
      if (!e.deltaMode && Math.abs(e.deltaY) < 80) {
        if (this.scrollY >= 24 || (this.scrollY += Math.abs(e.deltaY)) < 24) return;
      }
      this.show((this.page + dir + pages.length) % pages.length);
    };
    this.dismiss = () => this.close();
    this.cancelClick = e => { e.stopPropagation(); e.preventDefault(); this.close(); };
  }
  get active() { return !this.el.hidden; }
  open() {
    if (this.active || !this.allowed()) return;
    this.el.hidden = false;
    this.x = this.y = 0;
    this.dir = 0;
    const list = this.loadMount?.();
    this.slots[this.slot]?.classList.remove("selected");
    this.slot = -1;
    this.options = list || EMOTES;
    this.count = list ? list.length-1 : perPage-1;
    this.el.querySelector(".ew-pages").style.display = list ? "none" : "";
    if (list) {
      this.groups[this.page]?.setAttribute("display","none");
      if (this.loaded !== list) {
        this.loaded = list;
        this.mount.innerHTML = list.map((m,i)=>sector(EMOTES.find(e=>e.id===m.id).slot,i,360/this.count)).join("");
      }
      this.slots = this.mount.querySelectorAll(".ew-slot");
      this.mount.removeAttribute("display");
      this.page = 0;
      this.paint(0);
    } else {
      this.mount.setAttribute("display","none");
      this.slots = this.mainSlots;
      this.show(0);
    }
    window.addEventListener("wheel", this.scroll, {capture:true, passive:false});
    window.addEventListener("pointermove", this.move, true);
    window.addEventListener("mousedown", this.cancelClick, true);
    window.addEventListener("blur", this.dismiss);
    document.addEventListener("visibilitychange", this.dismiss);
    document.addEventListener("pointerlockchange", this.dismiss);
  }
  show(page) {
    this.groups[this.page]?.setAttribute("display", "none");
    this.tabs[this.page]?.classList.remove("selected");
    this.page = page;
    this.groups[page].removeAttribute("display");
    this.tabs[page].classList.add("selected");
    this.paint(wheelSlot(this.x, this.y));
  }
  paint(direction) {
    const slot = this.page * perPage + direction;
    if (slot !== this.slot) {
      this.slots[this.slot]?.classList.remove("selected");
      this.slots[slot].classList.add("selected");
      this.label.textContent = this.options[slot].label;
      this.slot = slot;
    }
    this.pointer.setAttribute("visibility", direction ? "visible" : "hidden");
    this.pointer.setAttribute("transform", `translate(${this.x} ${this.y})`);
  }
  close(confirm = false) {
    if (!this.active) return;
    this.el.hidden = true;
    window.removeEventListener("wheel", this.scroll, true);
    window.removeEventListener("pointermove", this.move, true);
    window.removeEventListener("mousedown", this.cancelClick, true);
    window.removeEventListener("blur", this.dismiss);
    document.removeEventListener("visibilitychange", this.dismiss);
    document.removeEventListener("pointerlockchange", this.dismiss);
    if (confirm && this.allowed() && (this.loadMount?.() || EMOTES) === this.options) this.play(this.options[this.slot]);
  }
  onDestroy() { this.dispose(); }
  dispose() { this.close(); this.el.remove(); }
}
