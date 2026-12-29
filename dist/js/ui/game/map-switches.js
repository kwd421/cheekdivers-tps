import { contentText } from "../../content/pack.js";

// The map's switches (the simulation's mode.switches) as buttons at the left
// of the screen: name and state.
export function mountMapSwitches(mode) {
  const switches = mode.switches;
  if (!switches?.ids.length) return null;
  const panel = document.createElement("div");
  const refresh = [];
  panel.className = "map-switches";
  for (const id of switches.ids) {
    const button = document.createElement("button");
    button.dataset.switch = id;
    let shown;
    const show = () => {
      const on = switches.on(id);
      if (on === shown) return;
      shown = on;
      button.textContent = `${contentText(`switch.${id}`)} ${contentText(on ? "switch.on" : "switch.off")}`;
      button.classList.toggle("active", on);
    };
    button.onclick = () => {
      mode.sendRuleCommand("switches.toggle", id);
      // Space (roll) must not press it again.
      button.blur();
    };
    show();
    refresh.push(show);
    panel.append(button);
  }
  mode.hud.append(panel);
  mode.refreshMapSwitches = () => { for (const show of refresh) show(); };
  return switches;
}
