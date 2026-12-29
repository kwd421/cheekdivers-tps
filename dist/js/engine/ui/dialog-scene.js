export class DialogScene {
  set({ text = "", name = "", theme = "basic", namePosition = "center", controls = false, onControl, portrait = "", background = "", fit = "cover",
    backgroundColor = "#000", vignetteX = 0, vignetteY = 0, choices = [], title = "", location = "", onChoice } = {}) {
    const { background: bg, text: content, face, img, heading, title: headingText, place, initial, location: locationText, choices: list } = this.nodes;
    const el = this.el, shown = this.setTheme(theme, namePosition);
    bg.style.backgroundColor = backgroundColor;
    bg.style.backgroundImage = background ? `url(${JSON.stringify(String(background))})` : "";
    bg.style.backgroundSize = this.fits[fit] || "cover";
    const clamp = (v) => Math.max(0, Math.min(1, Number(v) || 0));
    el.style.setProperty("--vignette-x", clamp(vignetteX));
    el.style.setProperty("--vignette-y", clamp(vignetteY));
    this.setFrameTheme(shown);
    this.panel.hidden = !text && !name;
    this.setNameTag(name);
    content.textContent = text;
    face.hidden = shown !== "portrait";
    if (portrait) img.src = portrait; else img.removeAttribute("src");
    heading.hidden = !title;
    headingText.textContent = title;
    const chars = [...String(location)];
    place.hidden = !location;
    initial.textContent = chars[0] ?? "";
    locationText.textContent = chars.slice(1).join("");
    this.setControls(controls, onControl);
    list.replaceChildren();
    choices.slice(0, 3).forEach((choice, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = String(choice);
      button.onclick = () => {
        this.pick(index, onChoice);
      };
      list.append(button);
    });
    this.choice = null;
  }
  pick(index, onChoice) {
        this.choice = index + 1;
        this.resolveChoice?.(this.choice);
        this.resolveChoice = null;
        onChoice?.(this.choice);
  }
  choose() { return this.choice ? Promise.resolve(this.choice) : new Promise((resolve) => { this.resolveChoice = resolve; }); }
  dispose() {
    this.resolveChoice?.(null);
    this.frame.dispose();
    this.el.remove();
  }
}
