// Page-level input and lifecycle over the ScreenFlow: a lost tab or 3D
// context cancels loading, the wheel zooms, H toggles the overlay.
export function wireAppEvents(flow) {
  const { canvas, ui } = flow;
  window.addEventListener("pagehide", () => {
    if (!flow.preparingRaid) return;
    flow.cancelRaidPreparation();
    flow.deployFailed();
  });
  canvas.addEventListener("webglcontextlost", () => {
    if (!flow.preparingRaid) return;
    flow.cancelRaidPreparation();
    flow.deployFailed("3D 화면이 잠시 끊겼어. 복구된 뒤 다시 출격을 눌러 줘.");
  });
  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      if (!flow.preparingRaid) flow.traversal?.zoom(e.deltaY);
    },
    { passive: false },
  );
  window.addEventListener("keydown", (e) => {
    if (flow.preparingRaid) return;
    if (e.key.toLowerCase() === "h") ui.classList.toggle("minimal");
  });
}
