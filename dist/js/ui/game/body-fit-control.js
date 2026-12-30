import { bodySize, setBodySize } from "../../rules/settings/settings.js";

export function bodyFitControl(group, players) {
  const label = document.createElement("label");
  label.className = "rr-fit";
  label.hidden = true;
  label.innerHTML = '가슴 크기<input type="range" min="0" max="100" step="1"><output></output>';
  const slider = label.querySelector("input"), value = label.querySelector("output");
  let fit;
  function apply(save) {
    if (!fit || slider.disabled) return;
    setBodySize(fit, slider.valueAsNumber, save);
    value.textContent = bodySize(fit) + "%";
  }
  slider.oninput = () => apply(false);
  slider.onchange = () => apply(true);
  slider.onkeydown = e => { if (e.code !== "Escape") e.stopPropagation(); };
  label.onpointerdown = e => e.stopPropagation();
  group.append(label);
  return (player, disabled) => {
    fit = players.find(p => p.id === player)?.bodyFit;
    label.hidden = !fit;
    slider.disabled = !fit || disabled;
    if (fit) {
      slider.value = String(bodySize(fit));
      value.textContent = slider.value + "%";
    }
  };
}
