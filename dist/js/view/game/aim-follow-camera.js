import * as THREE from "three";
import { Vec3 } from "../../engine/lib/math/vec3.js";
import { GameplayCameraPolicy } from "./gameplay-camera-scale.js";
import { settings } from "../../rules/settings/settings.js";

export class AimFollowCamera extends GameplayCameraPolicy {
  constructor(render, options) {
    super({ target: new Vec3().copy(render.target) }, options);
    this.headWorld = new THREE.Vector3();
  }
  update(dt, render, player, input, observerCamera, paused = false, uiBlocked = false, deferCamera = false) {
    this.motionSicknessRelief = settings.general.motionSicknessRelief;
    const frame = { target: new Vec3().copy(render.target), size: render.size,
      yaw: render.yaw, elevation: render.elevation, width: innerWidth, height: innerHeight };
    super.update(dt, frame, { position: player.root.position, inventoryOpen: player.inventoryOpen,
      dead: player.dead }, input, observerCamera, paused, uiBlocked, () => {
      const head = player.model.headBone?.();
      return head ? head.getWorldPosition(this.headWorld) : null;
    });
    render.target.copy(frame.target);
    if (!deferCamera) render.updateCamera();
  }
  updateZoom(render, input, ads, profileZoom, aiming) {
    const camera = render.camera, projection = camera.projectionMatrix.elements;
    const frame = { target: new Vec3().copy(render.target), size: render.size,
      yaw: render.yaw, elevation: render.elevation, width: innerWidth, height: innerHeight,
      camera: { zoom: camera.zoom,
        shiftX: camera.isPerspectiveCamera ? -projection[8] : projection[12],
        shiftY: camera.isPerspectiveCamera ? -projection[9] : projection[13] } };
    super.updateZoom(frame, input, ads, profileZoom, aiming);
    render.target.copy(frame.target);
    camera.zoom = frame.camera.zoom;
    camera.updateProjectionMatrix();
    render.updateCamera();
  }
}
