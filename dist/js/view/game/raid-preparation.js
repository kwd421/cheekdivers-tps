import { IrisWipe } from "../../engine/game/iris-wipe.js";
export const preparationViewMethods = {
  hidePreparation(preparation, activate, mode) {
      const iris = activate && mode === this.traversal && !mode.thirdPerson;
      preparation.screen?.hide(iris ? IrisWipe.anchor(this.render, mode.player.root) : null);
  },
};
