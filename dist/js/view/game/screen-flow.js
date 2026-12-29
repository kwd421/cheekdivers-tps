import { createFrameLoop } from "./frame-loop.js";
import { preparationMethods } from "./raid-preparation-assembly.js";
import { mapReviewMethods } from "./map-review.js";
import { raidLaunchMethods } from "./raid-launch-assembly.js";
import { ScreenFlow as FlowState } from "../../rules/game/screen-flow.js";
import { preparationViewMethods } from "./raid-preparation.js";
import { raidLaunchViewMethods } from "./raid-launch.js";
import { titleMethods } from "./title-flow.js";
import { readyFlowMethods } from "./ready-flow.js";
import { coopFlowMethods } from "./coop-flow.js";
export class ScreenFlow extends FlowState {
  constructor(parts) {
    super(parts);
    this.frames = createFrameLoop(this);
    this.mapFactories = parts.mapFactories;
  }
}
Object.assign(ScreenFlow.prototype, preparationMethods, mapReviewMethods, raidLaunchMethods, preparationViewMethods, raidLaunchViewMethods, coopFlowMethods, titleMethods, readyFlowMethods);
