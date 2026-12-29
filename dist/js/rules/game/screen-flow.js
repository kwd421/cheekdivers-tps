import { SHOULDER_GAME } from "../../content/games/shoulder.js";

export class ScreenFlow {
  constructor(parts) {
    Object.assign(this, parts);
    this.game = SHOULDER_GAME;
    this.traversal = this.map = this.preparingRaid = null;
    this.currentView = 0;
    this.roofVisible = true;
    const flow = this;
    this.modes = { get traversal() { return flow.traversal; } };
  }
}
