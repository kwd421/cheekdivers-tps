import { packed } from "../../content/pack.js";
import { DialogScene as DialogContent } from "../../engine/ui/dialog-scene.js";
// The story overlay (user 2026-11-11, our own drawing after the Trickcal
// story screens): a background picture with vignettes, the dialogue box at
// the bottom (themes basic / thought / surprise from speech-bubble.js, or
// portrait: a grey pill with a round framed face), up to three choices, an
// episode title and a location band. choose() resolves to the picked
// one-based number (null if the scene is disposed first). Optional round
// controls top right (skip / auto / menu).
import { ARROW, StoryFrame, BOX_THEMES, nameTagMarkup, setNameTag } from "./speech-bubble.js";

const THEMES = [...BOX_THEMES, "portrait"];
// Round buttons top right: skip, auto, menu (onControl gets the name).
const CONTROLS = { skip: '<path d="M5 5 12 12 5 19M12 5 19 12 12 19"/>', auto: "", menu: '<path d="M5 7H19M5 12H19M5 17H19"/>' };
const FITS = { center: "auto", height: "auto 100%", width: "100% auto", cover: "cover" };

// Title ornament: two green bars, a cloud crown with leaves over the title,
// dotted rows, and a four-point star under it (viewBox 720 x 230; the title
// text sits in the gap, y 110-190).
const LEAF = "M0 0C10-16 30-20 46-14 38 2 20 10 0 0Z";
const dots = (y, x0, x1, r=3.6) => {
  let s = "";
  for (let x = x0; x <= x1; x += 15) s += `<circle cx="${x}" cy="${y}" r="${r}"/>`;
  return s;
};
const ornament = field => `<svg class="story-title__ornament" viewBox="0 0 720 230" aria-hidden="true">
${field ? `<g class="line"><path d="M20 69Q20 80 31 80H299Q307 80 304 71"/><path d="M700 69Q700 80 689 80H421Q413 80 416 71"/>
<path d="M300 66C277 67 276 45 293 46C286 29 301 18 325 24C325 9 343 0 360 0C377 0 395 9 395 24C419 18 434 29 427 46C444 45 443 67 420 66"/>
<path d="M43 230Q43 220 57 220H316"/><path d="M677 230Q677 220 663 220H404"/></g>
<g class="fill"><path transform="translate(266 60) scale(-1.07 1.16) rotate(-16)" d="M0 0C7-19 31-21 47-13 40 3 22 13 5 2Q10 0 30-6Q12-6 0 0Z"/><path transform="translate(454 60) scale(1.07 1.16) rotate(-16)" d="M0 0C7-19 31-21 47-13 40 3 22 13 5 2Q10 0 30-6Q12-6 0 0Z"/>
<path transform="translate(0 6)" d="M360 204Q363 210 370 214Q363 218 360 224Q357 218 350 214Q357 210 360 204Z"/><circle cx="338" cy="220" r="4"/><circle cx="382" cy="220" r="4"/></g>
<g class="dots">${dots(98,60,315,3.12)}${dots(98,400,655,3.12)}` : `<g class="line"><path d="M20 92Q20 80 34 80H286Q300 80 300 66"/><path d="M700 92Q700 80 686 80H434Q420 80 420 66"/>
<path d="M300 66Q290 44 312 40Q314 18 338 22Q346 4 360 4Q374 4 382 22Q406 18 408 40Q430 44 420 66"/>
<path d="M30 204Q30 214 44 214H330"/><path d="M690 204Q690 214 676 214H390"/></g>
<g class="fill"><path transform="translate(232 62) scale(-1 1) rotate(-30)" d="${LEAF}"/><path transform="translate(488 62) rotate(-30)" d="${LEAF}"/>
<path d="M360 196Q362 210 374 214Q362 218 360 232Q358 218 346 214Q358 210 360 196Z"/><circle cx="332" cy="214" r="4"/><circle cx="388" cy="214" r="4"/></g>
<g class="dots">${dots(104, 60, 320)}${dots(104, 400, 660)}`}</g></svg>`;

const TITLE_STYLE = packed("presentation", "story", { ornament: ornament(false) });
export const CHAPTER_ORNAMENT = TITLE_STYLE.chapter ?? ornament(true);

export class DialogScene extends DialogContent {
  constructor(options = {}) {
    super();
    this.el = document.createElement("section");
    this.el.className = "story-scene";
    this.el.innerHTML = `<div class="story-scene__background"></div><div class="story-scene__vignette"></div>` +
      `<div class="story-title">${TITLE_STYLE.ornament}<strong class="story-title__text"></strong></div>` +
      `<div class="story-controls"></div><div class="story-choices"></div><div class="story-location"><b></b><span></span></div>` +
      `<div class="story-panel">${nameTagMarkup()}<div class="story-portrait"><img alt=""></div>` +
      `<p class="story-panel__text"></p>${ARROW}</div>`;
    (options.parent || document.body).append(this.el);
    this.panel = this.el.querySelector(".story-panel");
    this.frame = new StoryFrame(this.panel, "basic");
    this.fits = FITS;
    const find = selector => this.el.querySelector(selector);
    this.nodes = {
      background: find(".story-scene__background"), text: find(".story-panel__text"),
      face: find(".story-portrait"), img: find(".story-portrait img"),
      heading: find(".story-title"), title: find(".story-title__text"),
      place: find(".story-location"), initial: find(".story-location b"),
      location: find(".story-location span"), choices: find(".story-choices"),
    };
    this.set(options);
  }
  setTheme(theme, namePosition) {
    const el = this.el, shown = THEMES.includes(theme) ? theme : "basic";
    el.dataset.theme = shown;
    el.dataset.namePosition = ["left", "center", "right"].includes(namePosition) ? namePosition : "center";
    return shown;
  }
  setFrameTheme(shown) {
    this.frame.svg.style.display = shown === "portrait" ? "none" : "";
    if (shown !== "portrait") this.frame.setTheme(shown);
  }
  setNameTag(name) { setNameTag(this.panel, name); }
  setControls(controls, onControl) {
    const bar = this.el.querySelector(".story-controls");
    bar.replaceChildren();
    if (controls) for (const [key, icon] of Object.entries(CONTROLS)) {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.control = key;
      button.innerHTML = icon ? `<svg viewBox="0 0 24 24" aria-hidden="true">${icon}</svg>` : "AUTO";
      button.onclick = () => onControl?.(key);
      bar.append(button);
    }
  }
}
