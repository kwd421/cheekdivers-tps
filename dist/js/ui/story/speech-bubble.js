import { packed } from "../../content/pack.js";
import { SpeechBubble as BubbleContent } from "../../engine/ui/speech-bubble.js";
// The story look (user 2026-11-11: our own drawing; nothing copied). Over a
// head: the bubble from the Trickcal story scenes - a plain white rounded
// box with a soft shadow, a curved tail down to the speaker and a small
// green arrow; no name. In engine/dialog-scene.js: the dialogue box from the
// story-card generator the user showed - its traced box outlines (basic,
// thought, surprise) under a centred yellow name tag. SpeechBubble is the DOM part, placed in screen pixels (place:
// the tail's tip); WorldBubble keeps one over a world point (a speaker's
// head) as a Lifecycle object.

import { FRAME_BOX, FRAME_GLINT, FRAME_OUTLINES, FRAME_RIM, FRAME_SHADOW } from "../../content/story/story-frames.js";

const SVG = "http://www.w3.org/2000/svg";
export const STORY_STYLE = packed("presentation", "story", {
  box: FRAME_BOX, shadow: FRAME_SHADOW, rim: FRAME_RIM,
  glint: FRAME_GLINT, outlines: FRAME_OUTLINES,
  bubblePath,
  nameTag: '<div class="story-name"><span class="story-name__text"></span></div>',
  tail: '<svg class="speech-bubble__tail" viewBox="-30 -30 34 32" aria-hidden="true"><path d="M-27 -30H-6Q-4 -12 2 0Q-12 -6 -27 -30Z"/></svg>',
  themes: ["basic", "thought", "surprise"],
});
export const BOX_THEMES = STORY_STYLE.themes;

// The head bubble's outline for a w x h box, in its own pixels: a plain
// rounded box (the tail is drawn apart).
function bubblePath(w, h) {
  const r = Math.min(h * 0.42, 30);
  return `M${r} 0H${w - r}Q${w} 0 ${w} ${r}V${h - r}Q${w} ${h} ${w - r} ${h}H${r}Q0 ${h} 0 ${h - r}V${r}Q0 0 ${r} 0Z`;
}

let frames = 0;
// A frame SVG filling `host` (position:relative). Traced themes (basic,
// thought, surprise; engine/story-frames.js) scale the generator's box with
// its shadow and white rim; "bubble" is redrawn at the host's pixel size.
export class StoryFrame {
  constructor(host, theme = "basic") {
    const id = `story-frame-${++frames}`;
    this.svg = document.createElementNS(SVG, "svg");
    this.svg.setAttribute("class", "story-frame");
    this.svg.setAttribute("aria-hidden", "true");
    this.svg.setAttribute("preserveAspectRatio", "none");
    this.svg.innerHTML = `<defs><linearGradient id="${id}-fill" x1="0" y1="0" x2="0" y2="1"><stop offset=".01" stop-color="#fff" stop-opacity=".9"/>` +
      `<stop offset=".99" stop-color="#fff"/></linearGradient><clipPath id="${id}-clip"><path/></clipPath></defs>` +
      `<path class="story-frame__shadow"/><path class="story-frame__fill" fill="url(#${id}-fill)" clip-path="url(#${id}-clip)"/>` +
      `<ellipse class="story-frame__glint"/>`;
    this.glint = this.svg.querySelector("ellipse");
    this.paths = this.svg.querySelectorAll("path");
    this.host = host;
    this.theme = theme;
    host.prepend(this.svg);
    this.observer = !STORY_STYLE.outlines[theme] && typeof ResizeObserver === "function" ? new ResizeObserver(() => this.draw()) : null;
    this.observer?.observe(host);
    this.draw();
  }
  setTheme(theme) { if (this.theme !== theme) { this.theme = theme; this.draw(); } }
  draw() {
    const traced = STORY_STYLE.outlines[this.theme];
    const w = traced ? STORY_STYLE.box[0] : this.host.offsetWidth,
      h = traced ? STORY_STYLE.box[1] : this.host.offsetHeight;
    if (!w || !h || (this.lastTheme === this.theme && this.w === w && this.h === h)) return;
    this.w = w; this.h = h; this.lastTheme = this.theme;
    const d = traced ? `M${traced}Z` : STORY_STYLE.bubblePath(w, h);
    this.svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
    for (const path of this.paths) path.setAttribute("d", d);
    const [, shadow, fill] = this.paths; // [clip, shadow, fill]
    shadow.setAttribute("transform", traced ? `translate(${STORY_STYLE.shadow})` : "");
    shadow.style.display = traced ? "" : "none";
    fill.setAttribute("stroke-width", traced ? STORY_STYLE.rim * 2 : 0);
    const glint = STORY_STYLE.glint[this.theme];
    this.glint.style.display = glint ? "" : "none";
    if (glint) ["cx", "cy", "rx", "ry"].forEach((key, i) => this.glint.setAttribute(key, glint[i]));
  }
  dispose() { this.observer?.disconnect(); this.svg.remove(); }
}

// The yellow name pill over a dialogue box (hidden when there is no name).
export function nameTagMarkup() { return STORY_STYLE.nameTag; }
export function setNameTag(root, name = "") {
  const tag = root.querySelector(".story-name");
  tag.querySelector(".story-name__text").textContent = name;
  tag.hidden = !name;
}

// The "next" arrow: a rounded green chevron with a notched top over its
// shadow (as the generator's, 168 x 116).
const CHEVRON = "M14 14 79 92 144 14 142.3 15.2C124.2 25.9 102.4 32.1 79 32.1 55.6 32.1 33.8 25.9 15.7 15.2Z";
const DEFAULT_ARROW = `<svg class="story-next" viewBox="0 0 168 116" aria-hidden="true"><path class="story-next__shadow" transform="translate(0 6)" d="${CHEVRON}"/>` +
  `<path d="${CHEVRON}"/></svg>`;
export const ARROW = packed("presentation", "story", { arrow: DEFAULT_ARROW }).arrow;
export class SpeechBubble extends BubbleContent {
  constructor({ text = "", parent = document.body } = {}) {
    super();
    this.el = document.createElement("div");
    this.el.className = "speech-bubble";
    this.el.innerHTML = STORY_STYLE.tail +
      `<div class="speech-bubble__body"><p class="speech-bubble__text"></p>${ARROW}</div>`;
    this.body = this.el.querySelector(".speech-bubble__body");
    this.textEl = this.el.querySelector(".speech-bubble__text");
    parent.append(this.el);
    this.frame = new StoryFrame(this.body, "bubble");
    this.set({ text });
  }
}

import { WorldBubble as ProjectedBubble } from "../../engine/ui/speech-bubble.js";
import { defineUiWarm } from "../../engine/ui/ui-warm.js";
export class WorldBubble extends ProjectedBubble {
  constructor(render, target, options = {}) {
    super(render, target, options, new SpeechBubble(options));
  }
}


// One lifecycle entry owns every dialogue bubble for the raid.
export class BubblePool {
  constructor(render) {
    const canvas = render.renderer.domElement, viewport = { rect: canvas.getBoundingClientRect() };
    this.resize = new ResizeObserver(() => { viewport.rect = canvas.getBoundingClientRect(); });
    this.resize.observe(canvas);
    this.slots = Array.from({ length: 8 }, () => {
      const point = {}, content = new SpeechBubble(), slot = { point, active: false, text: "" };
      content.place(0, 0, false);
      slot.bubble = new ProjectedBubble(render, () => slot.follow ? slot.follow(slot.anchor) : point,
        { viewport, lift: 1.6 }, content);
      return slot;
    });
    const first = this.slots[0];
    this.dropWarm = defineUiWarm(() => first.bubble.bubble.warm("…", () => first.active));
  }
  say(target, text, seconds = 3, follow = null) {
    let slot = this.slots[0];
    for (const candidate of this.slots) {
      if (!candidate.active) { slot = candidate; break; }
      if (candidate.bubble.age > slot.bubble.age) slot = candidate;
    }
    slot.active = true;
    slot.anchor = follow ? target : null;
    slot.follow = follow;
    if (!follow) {
      slot.point.x = target.x; slot.point.y = target.y; slot.point.z = target.z;
    }
    const bubble = slot.bubble;
    bubble.age = 0; bubble.seconds = seconds; bubble.done = false;
    if (slot.text !== text) {
      slot.text = text;
      bubble.bubble.textEl.textContent = text;
      if (!bubble.bubble.frame.observer) bubble.bubble.frame.draw();
    }
    return bubble;
  }
  lateUpdate(dt) {
    for (const slot of this.slots) if (slot.active) {
      slot.bubble.lateUpdate(dt);
      if (slot.bubble.done) { slot.active = false; slot.anchor = slot.follow = null; }
    }
  }
  onDestroy() {
    this.resize.disconnect();
    this.dropWarm();
    for (const slot of this.slots) slot.bubble.onDestroy();
  }
}
