import { IrisWipe } from "../../engine/game/iris-wipe.js";
import { thirdPersonView } from "../game/tps-camera.js";
const DEATH_IRIS = Object.freeze({ focus: 170, in: 0.5, out: 0.45 });
export class PlayerDeathView {
  constructor(combat) { this.combat = combat; }
  start() {
    if (thirdPersonView(this.combat.ai.map)) return;
    this.combat.iris = new IrisWipe();
    this.combat.iris.close(DEATH_IRIS.focus, DEATH_IRIS.in);
  }
  update(dt, close) {
    const { player, iris } = this.combat, { render } = this.combat.view;
    if (!iris) return false;
    if (close && iris.to > 0) iris.close(0, DEATH_IRIS.out);
    iris.update(dt, IrisWipe.anchor(render, player.root));
    return iris.settled && iris.to === 0;
  }
}
