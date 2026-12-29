import * as THREE from "three";
import { mapFor } from "../../content/campaign/definitions.js";
import { rulesOf } from "../../content/games/rules-of.js";
import { aimDrawMethods } from "../../ui/combat/aim-rig-draw.js";

export class AimRigView {
  constructor(combat) {
    this.combat = combat;
    this.raycaster = new THREE.Raycaster();
    this.rayNdc = new THREE.Vector2();
    this.plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    // The game's own crosshair (rules crosshair: content/games/shoulder.js),
    // or null: the gauges, distance and ticks drawn as Duckov's.
    this.crosshair = rulesOf(combat.ai.map).crosshair ?? null;
    const readouts = this.crosshair?.readouts !== false;
    // The gauges' own canvas, at the size a wide crosshair needs at 2x (made
    // now, not grown mid-raid; aim-rig-draw.js still grows it past that).
    if (readouts) {
      const ammo = new OffscreenCanvas(1280, 1280);
      this.ammoLayer = { canvas: ammo, ctx: ammo.getContext("2d"), slots: [{}, {}] };
    }
    if (readouts && mapFor(combat.ai.map.id).aimDistanceReadout !== false) {
      const distance = new OffscreenCanvas(256, 64);
      this.distanceLayer = { canvas: distance, ctx: distance.getContext("2d") };
    }
  }
  get width() { return innerWidth; }
  get height() { return innerHeight; }
  get cameraZoom() { return this.combat.view.render.camera.zoom; }
  get viewSize() { return this.combat.view.render.size; }
  get render() { return this.combat.view.render; }
  bind(aim) {
    this.clearOnBlur = () => aim.reset();
    this.clearOnHidden = () => { if (document.hidden) aim.reset(); };
    window.addEventListener("blur", this.clearOnBlur);
    window.addEventListener("pagehide", this.clearOnBlur);
    document.addEventListener("visibilitychange", this.clearOnHidden);
    for (const [name, method] of Object.entries(aimDrawMethods)) aim[name] = method.bind(aim);
  }
  dispose() {
    window.removeEventListener("blur", this.clearOnBlur);
    window.removeEventListener("pagehide", this.clearOnBlur);
    document.removeEventListener("visibilitychange", this.clearOnHidden);
  }
}
