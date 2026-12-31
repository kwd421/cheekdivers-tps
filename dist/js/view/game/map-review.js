import { DEFAULT_MAP } from "../../content/campaign/definitions.js";
import { applyMapEnvironment, disposeWorld, fittedViewSize } from "../../engine/game/world-lifecycle.js";
import { WorldQuery } from "./world-query.js";
import { mountGreybox } from "../world/greybox.js";
// Review, recordings and live generation agree on which seed wins.
export function mapSeed(seed) {
  if (seed === undefined && globalThis.__REEDLINE_DEV_API__) {
    const query = new URLSearchParams(location.search);
    if (query.has("seed")) return Number(query.get("seed"));
  }
  return seed;
}

// ScreenFlow methods. Loading a map into the scene, and the ?map= review
// overlay over it (map and model picker, views, roofs, gear).
export const mapReviewMethods = {
  setRoofs(visible) {
    this.roofVisible = visible;
    for (const building of this.map.buildings || [])
      if (building.userData.roof) building.userData.roof.visible = visible;
    this.roofButton?.(visible);
  },
  loadMap(id, preparation = null, seed, faction, preparedDocument, job) {
    const { render, ui } = this;
    if (globalThis.__REEDLINE_DEV_API__) this.shaderGuard.disarm();
    if (this.preparingRaid !== preparation) this.cancelRaidPreparation();
    if (this.traversal) {
      this.traversal.dispose();
      this.traversal = null;
      ui.classList.remove("walking");
    }
    const selected = this.mapFactories[id] ? id : DEFAULT_MAP;
    disposeWorld(render, this.map);
    const factory = this.mapFactories[selected];
    const query = new URLSearchParams(location.search);
    seed = mapSeed(seed);
    const map = this.map = preparedDocument || seed !== undefined || faction || job
      ? factory.create({ seed, faction, job, document: preparedDocument }) : factory.create();
    const unlimitedSupport = query.get("unlimitedSupport");
    if (unlimitedSupport === "0" || unlimitedSupport === "1") map.unlimitedSupport = unlimitedSupport === "1";
    ui.classList.toggle("model-only", Boolean(map.modelOnly));
    this.currentView = 0;
    this.roofVisible = true;
    render.yaw = map.cameraYaw ?? Math.PI * 0.24;
    render.elevation = map.cameraElevation ?? 0.82;
    render.scene.add(map.root);
    applyMapEnvironment(render, map);
    map.riverReflection?.mount(render, map.root);
    render.view(map.reviewViews[0].at, fittedViewSize(map.reviewViews[0], map, this.canvas));
    if (!map.modelOnly) render.fit(map.root);
    if (!preparation && !map.modelOnly) mountGreybox(render, map, new WorldQuery(map));
    this.showMapReview?.(map, selected);
  },
};
