import icon from "../../../assets/item-art/ammo-macaron.png";
import { TITLE_MEDIA } from "../../content/media.js";
import { createTitleCheek } from "./title-cheek.js";

export function showTitle({ deck, onStart }) {
  document.querySelector('link[rel="icon"]').href = icon;
  const screen = document.createElement("div");
  screen.className = "title-screen";
  screen.innerHTML = `<img class="title-screen__art" alt="" src="${TITLE_MEDIA.art}"><p class="title-screen__prompt">${TITLE_MEDIA.prompt}</p>`;
  const passes = (e) => e.type.startsWith("key") &&
    (e.metaKey || e.ctrlKey || e.altKey || ["F5", "F11", "F12"].includes(e.code));
  const blocked = ["keydown", "keyup", "pointerdown", "pointerup", "pointermove", "mousedown", "mouseup",
    "click", "dblclick", "contextmenu", "wheel"];
  const cheek = TITLE_MEDIA.start === "cheek" ? createTitleCheek(screen) : {
    grab: () => true, drag() {}, release: done => (done(), true),
  };
  if (typeof TITLE_MEDIA.logo === "string") {
    const logo = document.createElement("img");
    logo.className = "title-screen__cheek";
    logo.style.objectFit = "contain";
    logo.alt = "";
    logo.src = TITLE_MEDIA.logo;
    screen.append(logo);
  }
  let pressed = false, leaving = false, closed = false;
  const coop = document.createElement("button");
  coop.className = "title-screen__coop";
  screen.classList.add("title-flight");
  screen.querySelector(".title-screen__prompt").textContent = "로고의 볼을 당겨도 탑승해요";
  coop.innerHTML = `<strong>${deck} 탑승</strong><kbd>Enter</kbd>`;
  coop.onclick = () => { finish(); onStart(); };
  screen.append(coop);
  const finish = (animate = true) => {
    closed = true;
    for (const type of blocked) window.removeEventListener(type, handle, true);
    if (animate && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      screen.inert = true;
      screen.style.pointerEvents = "none";
      screen.animate({ opacity: [1, 0] }, 260).onfinish = () => screen.remove();
    } else screen.remove();
  };
  const handle = (e) => {
    if (passes(e) || e.target.closest?.("dialog")) return;
    if (!leaving && e.type === "keydown") {
      if (e.code === "Tab") return;
      if ((e.code === "Enter" || e.code === "NumpadEnter") && !e.target.closest?.("button")) {
        // The deck installs its Enter-to-launch listener in the same turn.
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!e.repeat) coop.click();
        return;
      }
    }
    if (!leaving && e.target.closest?.(".title-screen button")) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (leaving) return;
    if (e.type === "pointerdown") pressed = cheek.grab(e.clientX, e.clientY);
    if (e.type === "pointermove") cheek.drag(e.clientX, e.clientY);
    if (pressed && e.type === "pointerup") {
      pressed = false;
      leaving = cheek.release(() => { if (closed) return; finish(); onStart(); });
    }
  };
  for (const type of blocked) window.addEventListener(type, handle, { capture: true, passive: false });
  document.body.append(screen);
  return { close: () => finish(false) };
}
