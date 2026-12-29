import * as THREE from "three";
import { shadowInView, ACTOR_REACH, ACTOR_CENTRE } from "../../engine/core/actor-shadows.js";

// Whether an actor can show this frame: inside the camera's view, or its
// shadow can fall on screen while sun shadows are on (engine/core/
// actor-shadows.js, which also leaves it out of the shadow pass). A body
// posed off-view is not drawn, so its skin need not be posed
// (courier.js setVisualActive). The camera is last frame's: the reach covers
// a frame of camera movement as well as every pose (arms up, lying flat).
export class OnCamera {
  constructor(render) {
    this.render = render;
    this.view = new THREE.Frustum();
    this.matrix = new THREE.Matrix4();
    this.center = new THREE.Vector3();
    this.frame = -1;
    this.shadowOn = false;
  }
  refresh() {
    const { renderer, camera, sun } = this.render, frame = renderer.info.render.frame;
    if (frame === this.frame) return;
    this.frame = frame;
    camera.updateMatrixWorld();
    this.view.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    this.shadowOn = Boolean(sun?.castShadow);
  }
  // object: the actor root (its position, and its scale for a scaled body).
  sees(object) {
    this.refresh();
    const scale = Math.max(object.scale.x, object.scale.y, object.scale.z), reach = ACTOR_REACH * scale;
    this.center.copy(object.position).y += ACTOR_CENTRE * scale;
    return shadowInView(this.view, this.center, reach, this.shadowOn ? (ACTOR_CENTRE + ACTOR_REACH) * scale : 0, this.render.sunOffset);
  }
}
